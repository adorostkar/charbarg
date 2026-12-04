import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Take the rendered page away after each test, so tests do not see each other.
afterEach(cleanup);
