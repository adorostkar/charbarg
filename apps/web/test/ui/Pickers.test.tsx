import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, test, vi } from "vitest";
import { Chips, Segmented, Tiles } from "../../src/ui/Pickers.tsx";

const pressed = (name: string) =>
  screen.getByRole("button", { name }).getAttribute("aria-pressed");

describe("Segmented", () => {
  const options = [
    { value: "on", label: "On" },
    { value: "off", label: "Off" },
  ];

  test("only the chosen option is marked as pressed", () => {
    render(<Segmented options={options} value="off" onChange={() => {}} />);
    expect(pressed("On")).toBe("false");
    expect(pressed("Off")).toBe("true");
  });

  test("a click reports the value and does not change the picker by itself", async () => {
    const onChange = vi.fn();
    render(<Segmented options={options} value="off" onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "On" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("on");
    expect(pressed("Off")).toBe("true");
  });

  test("it works with the keyboard: Tab to an option, then Enter or Space", async () => {
    function Picker() {
      const [value, setValue] = useState("on");
      return <Segmented options={options} value={value} onChange={setValue} />;
    }
    render(<Picker />);
    await userEvent.tab();
    await userEvent.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Off" }),
    );
    await userEvent.keyboard("{Enter}");
    expect(pressed("Off")).toBe("true");
    await userEvent.tab({ shift: true });
    await userEvent.keyboard(" ");
    expect(pressed("On")).toBe("true");
    expect(pressed("Off")).toBe("false");
  });
});

describe("Tiles", () => {
  const options = [
    { value: "hokm", label: "Hokm" },
    { value: "poker", label: "Poker" },
  ] as const;

  test("a tile shows the emblem of its game and reports its value", async () => {
    const onChange = vi.fn();
    const { container } = render(
      <Tiles
        options={options}
        value="hokm"
        onChange={onChange}
        emblem={(game) => game}
      />,
    );
    expect(container.querySelectorAll("svg.emblem")).toHaveLength(2);
    expect(pressed("Hokm")).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: "Poker" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("poker");
  });

  test("small tiles have no emblem", () => {
    const { container } = render(
      <Tiles small options={options} value="poker" onChange={() => {}} />,
    );
    expect(container.querySelector("svg")).toBeNull();
    expect(pressed("Poker")).toBe("true");
  });
});

describe("Chips", () => {
  test("the row has a name, and a chip shows its count", async () => {
    const onChange = vi.fn();
    render(
      <Chips
        label="Game"
        value="all"
        onChange={onChange}
        options={[
          { value: "all", label: "All", count: "6" },
          { value: "hokm", label: "Hokm", emblem: "hokm", count: "1" },
        ]}
      />,
    );
    expect(screen.getByRole("group", { name: "Game" })).toBeTruthy();
    expect(pressed("All 6")).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: "Hokm 1" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("hokm");
  });
});
