import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { LeaveDatePicker } from "@/components/leave/LeaveDatePicker";

const NOTE = "limit reached";
const open = (value: string, fullDates: string[]) => {
  const onChange = vi.fn();
  render(
    <LeaveDatePicker
      value={value}
      min="2027-01-05"
      onChange={onChange}
      isDateDisabled={(d) => d === "2027-01-16"}
      fullDates={fullDates}
      fullDateLabel={NOTE}
    />
  );
  fireEvent.click(screen.getByRole("button"));
  return onChange;
};

describe("LeaveDatePicker full dates", () => {
  it("blocks full dates and gives the reason; other blocked dates stay plain", () => {
    const onChange = open("2027-01-12", ["2027-01-04", "2027-01-13"]);
    // the full date before `min` is not marked
    expect(screen.getAllByTitle(NOTE).map((el) => el.textContent)).toEqual(["13"]);
    const full = screen.getByTitle(NOTE).closest("button")!;
    expect(full).toBeDisabled();
    fireEvent.click(full);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("16").closest("button")).toBeDisabled();
    fireEvent.click(screen.getByText("14"));
    expect(onChange).toHaveBeenCalledWith("2027-01-14");
  });

  it("shows the note only while a full date is on screen", () => {
    open("2027-01-12", ["2027-01-13"]);
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/next month/i));
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it("covers neighbouring-month days shown in the grid", () => {
    open("2027-01-12", ["2027-02-02"]);
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it("shows nothing extra when no date is full", () => {
    open("2027-01-12", []);
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });
});
