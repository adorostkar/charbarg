import { API } from "@charbarg/protocol";
import type { FastifyInstance } from "fastify";
import type { Context } from "../context.ts";
import { ApiFailure } from "../errors.ts";
import type { Lobby } from "../tables/lobby.ts";
import {
  readVoiceEvent,
  VOICE_EVENTS_PATH,
  VOICE_EVENTS_TYPE,
} from "../voice/events.ts";
import type { Voice } from "../voice/voice.ts";
import { route } from "./route.ts";

export function voiceRoutes(
  app: FastifyInstance,
  ctx: Context,
  lobby: Lobby,
  voice: Voice,
): void {
  // A guest may ask too: `find` lets a guest see only their own table.
  route(app, API.joinVoice, "user", ({ user, params }) =>
    voice.join(user, lobby.find(user, params.tableId!)),
  );

  const settings = ctx.config.voice;
  if (!settings) return;
  // The events of the voice service. The check of the signature needs
  // the body exactly as it was sent, so it is not read as JSON here.
  void app.register(async (scope) => {
    scope.addContentTypeParser(
      VOICE_EVENTS_TYPE,
      { parseAs: "string" },
      (_request, body, done) => done(null, body),
    );
    scope.post(VOICE_EVENTS_PATH, async (request) => {
      const event =
        typeof request.body === "string"
          ? readVoiceEvent(
              settings,
              request.headers.authorization,
              request.body,
              ctx.now(),
            )
          : null;
      if (!event) {
        throw new ApiFailure("unauthorized", "Not from the voice service");
      }
      // Someone is in a room now. Whatever token they came with, the
      // room is set to what the table says.
      if (event.event === "participant_joined" && event.room !== null) {
        voice.cameIn(event.room);
      }
      return {};
    });
  });
}
