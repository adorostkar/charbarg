import { describe, expect, it } from "vitest";
import { sha256, utf8Bytes } from "../../src/core/sha256.ts";

const hex = (bytes: number[]) =>
  bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("");

describe("SHA-256", () => {
  // The example messages of the standard (FIPS 180), and the empty message.
  it.each([
    ["", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
    ["abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
    [
      "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq",
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    ],
    [
      "a".repeat(1_000_000),
      "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0",
    ],
  ])("matches the published hash of a message (%#)", (message, hash) => {
    expect(hex(sha256(utf8Bytes(message)))).toBe(hash);
  });
});

describe("UTF-8", () => {
  it("encodes characters of 1, 2, 3 and 4 bytes", () => {
    expect(hex(utf8Bytes("a"))).toBe("61");
    expect(hex(utf8Bytes("é"))).toBe("c3a9");
    expect(hex(utf8Bytes("€"))).toBe("e282ac");
    expect(hex(utf8Bytes("😀"))).toBe("f09f9880");
    expect(hex(utf8Bytes("حکم"))).toBe("d8addaa9d985");
  });

  it("replaces half a surrogate pair, as browsers do", () => {
    expect(hex(utf8Bytes("\ud83d"))).toBe("efbfbd");
  });
});
