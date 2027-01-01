import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AiCommandCentre } from "../AiCommandCentre";

const mockAuthState = {
  profile: {
    id: "emp-p4",
    full_name: "Mustasam Abbasi",
    role: "admin",
    designation: "Administrator",
    department: "Management",
  },
  tenant: {
    id: "t-p4",
    name: "Ziel One",
    slug: "ziel",
    status: "active" as const,
    feature_mode: "all" as const,
    ai_enabled: true,
  },
  isSSA: false,
};

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => mockAuthState,
}));

describe("Phase 4 — Previous Chats Rail & Prompt Helper Drawer", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockAuthState.profile = {
      id: "emp-p4",
      full_name: "Mustasam Abbasi",
      role: "admin",
      designation: "Administrator",
      department: "Management",
    };
  });

  it("lists seeded chats, filters by search, and switches threads without losing unsent text", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AiCommandCentre />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByLabelText("Open chat without sending"));
    expect(screen.getByTestId("ziel-ai-chats-panel")).toBeInTheDocument();
    expect(screen.getByText("CaptainGo project overview")).toBeInTheDocument();

    // Type an unsent draft in the new chat
    const composer = screen.getByLabelText("Enter your command") as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: "Unsent draft message" } });

    // Search chats
    const searchInput = screen.getByLabelText("Search previous chats");
    fireEvent.change(searchInput, { target: { value: "CaptainGo" } });
    expect(screen.getByText("CaptainGo project overview")).toBeInTheDocument();
    expect(screen.queryByText("My annual leave balance")).not.toBeInTheDocument();

    // Switch into seeded chat
    fireEvent.click(screen.getByText("CaptainGo project overview"));
    expect(screen.getByText("What is the status of CaptainGo?")).toBeInTheDocument();

    // Clear search and confirm the unsent draft chat was preserved
    fireEvent.change(searchInput, { target: { value: "" } });
    expect(screen.getByText("Untitled draft")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Untitled draft"));
    expect((screen.getByLabelText("Enter your command") as HTMLTextAreaElement).value).toBe(
      "Unsent draft message"
    );
  });

  it("opens Prompt Helper, customises a prompt, and inserts it into composer without auto-submitting", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AiCommandCentre />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByLabelText("Open chat without sending"));
    fireEvent.click(screen.getByLabelText("Open prompt helper"));

    expect(screen.getByTestId("ziel-ai-prompt-helper")).toBeInTheDocument();
    // Admin sees Planning tab
    expect(screen.getByRole("button", { name: "Planning" })).toBeInTheDocument();

    const preview = screen.getByLabelText("Customise selected prompt") as HTMLTextAreaElement;
    fireEvent.change(preview, { target: { value: "Custom edited prompt for review" } });
    fireEvent.click(screen.getByRole("button", { name: /Insert into chat/i }));

    // Drawer closes, text lands in composer, and no message is auto-submitted
    expect(screen.queryByTestId("ziel-ai-prompt-helper")).not.toBeInTheDocument();
    expect((screen.getByLabelText("Enter your command") as HTMLTextAreaElement).value).toBe(
      "Custom edited prompt for review"
    );
    expect(screen.getByTestId("ziel-ai-welcome")).toBeInTheDocument();
  });

  it("hides Planning category in Prompt Helper for Employee role", () => {
    mockAuthState.profile = {
      id: "emp-worker",
      full_name: "Ali Hassan",
      role: "employee",
      designation: "Engineer",
      department: "Engineering",
    };

    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AiCommandCentre />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByLabelText("Open chat without sending"));
    fireEvent.click(screen.getByLabelText("Open prompt helper"));

    expect(screen.getByRole("button", { name: "Questions" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actions" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Planning" })).not.toBeInTheDocument();
  });
});
