import type { RemoteParticipant } from "livekit-client";
import {
  MicFailure,
  type LinkEnd,
  type MicProblem,
  type OpenLink,
} from "./link.ts";

/** What the browser says when the microphone does not open. */
function micProblem(error: unknown): MicProblem {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "micRefused";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "noMic";
  }
  return "micFailed";
}

/**
 * The real connection: the voice service is LiveKit, and this is its
 * library for the browser. The library is large, so it is loaded only
 * when a person opens a table with voice.
 */
export const openLiveKit: OpenLink = async (url, token, events) => {
  const { DisconnectReason, Room, RoomEvent, Track } =
    await import("livekit-client");
  const room = new Room({
    audioCaptureDefaults: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  const me = room.localParticipant;
  const canTalk = () => me.permissions?.canPublish === true;

  // The sound of the others plays through audio elements. They are kept
  // in the page, out of sight.
  const sink = document.createElement("div");
  sink.hidden = true;
  document.body.append(sink);

  // Whose sound I want. The voice service sends me only that: a person
  // I muted, or a table whose sound I turned off, costs no data.
  let quiet: { ids: readonly string[]; everyone: boolean } = {
    ids: [],
    everyone: false,
  };
  const wanted = (id: string) => !quiet.everyone && !quiet.ids.includes(id);
  const listenTo = (person: RemoteParticipant) => {
    for (const publication of person.trackPublications.values()) {
      if (publication.kind !== Track.Kind.Audio) continue;
      const want = wanted(person.identity);
      if (publication.isDesired !== want) publication.setSubscribed(want);
    }
  };

  /** Take away every audio element that plays no sound of the room. */
  const tidy = () => {
    const playing = new Set<Element>();
    for (const person of room.remoteParticipants.values()) {
      for (const publication of person.trackPublications.values()) {
        for (const element of publication.track?.attachedElements ?? []) {
          playing.add(element);
        }
      }
    }
    for (const element of [...sink.children]) {
      if (!playing.has(element)) element.remove();
    }
  };

  /** Close the microphone for real: stop sending, and let go of it. */
  const closeMic = async () => {
    for (const publication of [...me.trackPublications.values()]) {
      if (publication.track) await me.unpublishTrack(publication.track, true);
    }
  };

  let left = false;
  const ends: Partial<Record<number, LinkEnd>> = {
    [DisconnectReason.CLIENT_INITIATED]: "left",
    [DisconnectReason.DUPLICATE_IDENTITY]: "elsewhere",
    [DisconnectReason.PARTICIPANT_REMOVED]: "removed",
    [DisconnectReason.ROOM_DELETED]: "closed",
    [DisconnectReason.ROOM_CLOSED]: "closed",
  };

  room
    .on(RoomEvent.TrackPublished, (_publication, participant) => {
      listenTo(participant);
    })
    .on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind !== Track.Kind.Audio) return;
      if (track.attachedElements.length === 0) sink.append(track.attach());
      tidy();
    })
    .on(RoomEvent.TrackUnsubscribed, (track) => {
      for (const element of track.detach()) element.remove();
      tidy();
    })
    .on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      events.talking(speakers.map((speaker) => speaker.identity));
    })
    .on(RoomEvent.ParticipantPermissionsChanged, (_before, participant) => {
      if (participant.identity === me.identity) events.canTalk(canTalk());
    })
    .on(RoomEvent.AudioPlaybackStatusChanged, () => {
      events.canPlay(room.canPlaybackAudio);
    })
    .on(RoomEvent.Disconnected, (reason) => {
      sink.remove();
      events.ended(
        left ? "left" : (reason !== undefined && ends[reason]) || "lost",
      );
    });

  try {
    // Nothing is sent to me until I ask for it, person by person.
    await room.connect(url, token, { autoSubscribe: false });
  } catch (error) {
    sink.remove();
    throw error;
  }
  for (const person of room.remoteParticipants.values()) listenTo(person);

  return {
    get canTalk() {
      return canTalk();
    },
    get canPlay() {
      return room.canPlaybackAudio;
    },
    async setMic(on) {
      if (!on) return closeMic();
      try {
        await me.setMicrophoneEnabled(true);
      } catch (error) {
        // For a person who looks for the cause: the browser's own words.
        console.warn("The microphone did not open.", error);
        await closeMic().catch(() => {});
        throw new MicFailure(micProblem(error));
      }
    },
    async play() {
      await room.startAudio();
    },
    setQuiet(ids, everyone) {
      quiet = { ids, everyone };
      for (const person of room.remoteParticipants.values()) listenTo(person);
    },
    close() {
      left = true;
      void room.disconnect();
    },
  };
};
