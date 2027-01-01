import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AiCommandCentre } from "../AiCommandCentre";

const mockAuthState = {
  profile: {
    id: "emp-p6",
    full_name: "Mustasam Abbasi",
    role: "admin",
    designation: "Administrator",
    department: "Management",
  },
  tenant: {
    id: "t-p6",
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

function sendPrompt(prompt: string) {
  const composer = screen.getByLabelText("Enter your command") as HTMLTextAreaElement;
  fireEvent.change(composer, { target: { value: prompt } });
  fireEvent.click(screen.getByLabelText("Send command"));
}

describe("Phase 6 — Execution Inspector, Identity Confirmation & Approval Flow", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("reviews, confirms employee identity, executes selected actions, and records them in Action History", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AiCommandCentre />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByLabelText("Open chat without sending"));
    sendPrompt(
      "For CaptainGo, assign dashboard redesign to Ahmed due Friday, and log 2 hours against CaptainGo for API development."
    );

    // Proposal card + Execution Inspector both appear
    expect(screen.getByTestId("ziel-ai-proposal-card")).toBeInTheDocument();
    expect(screen.getByTestId("ziel-ai-inspector")).toBeInTheDocument();

    // Record 1 requires choosing between Ahmed Khan and Ahmed Raza
    expect(screen.getByTestId("ziel-ai-people-confirmation")).toBeInTheDocument();
    const markBtn = screen.getByRole("button", { name: /Mark as reviewed/i });
    expect(markBtn).toBeDisabled();

    // Select Ahmed Khan & confirm
    fireEvent.change(screen.getByLabelText("Employee for Ahmed"), {
      target: { value: "EMP-036" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Confirm team member/i }));

    // Now Record 1 can be marked reviewed -> auto-advances to Record 2 (work log)
    fireEvent.click(screen.getByRole("button", { name: /Mark as reviewed/i }));

    // Mark Record 2 reviewed
    fireEvent.click(screen.getByRole("button", { name: /Mark as reviewed/i }));

    // Execute both actions
    const executeBtn = screen.getByRole("button", { name: /Confirm & execute 2 actions/i });
    expect(executeBtn).not.toBeDisabled();
    fireEvent.click(executeBtn);

    // Inspector closes, Action History count updates to (2)
    expect(screen.queryByTestId("ziel-ai-inspector")).not.toBeInTheDocument();
    const historyTab = screen.getByRole("button", { name: /Action history/i });
    expect(historyTab).toHaveTextContent("(2)");

    fireEvent.click(historyTab);
    expect(screen.getByText("2 executed")).toBeInTheDocument();
  });

  it("blocks execution when a parent Create project action is deselected", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AiCommandCentre />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByLabelText("Open chat without sending"));
    sendPrompt(
      "Create a project called Customer Portal for ABC Limited. Create tasks for UI design."
    );

    expect(screen.getByTestId("ziel-ai-inspector")).toBeInTheDocument();

    // Uncheck the Create project draft
    fireEvent.click(screen.getByLabelText("Include Customer Portal"));

    expect(screen.getByText("Project creation required")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Confirm & execute 1 action/i })
    ).toBeDisabled();
  });

  it("shows compact validation error for invalid work-log duration and unlocks once corrected", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AiCommandCentre />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByLabelText("Open chat without sending"));
    sendPrompt("Log -2 hours against CaptainGo for API testing.");

    expect(screen.getByTestId("ziel-ai-inspector")).toBeInTheDocument();
    expect(screen.getByText("Check the work-log duration")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Mark as reviewed/i })).toBeDisabled();

    // Fix Duration field to valid value
    fireEvent.change(screen.getByLabelText("Duration"), {
      target: { value: "2 hours" },
    });

    expect(screen.queryByText("Check the work-log duration")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Mark as reviewed/i })).not.toBeDisabled();
  });
});
