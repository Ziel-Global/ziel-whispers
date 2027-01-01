import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AiCommandCentre } from "../AiCommandCentre";

const mockAuthState = {
  profile: {
    id: "emp-p5",
    full_name: "Mustasam Abbasi",
    role: "admin",
    designation: "Administrator",
    department: "Management",
  },
  tenant: {
    id: "t-p5",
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

function openChatAndSend(prompt: string) {
  const composer = screen.getByLabelText("Enter your command") as HTMLTextAreaElement;
  fireEvent.change(composer, { target: { value: prompt } });
  fireEvent.click(screen.getByLabelText("Send command"));
}

describe("Phase 5 — Rich In-Thread Cards (Queries, Planning & Errors)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockAuthState.profile = {
      id: "emp-p5",
      full_name: "Mustasam Abbasi",
      role: "admin",
      designation: "Administrator",
      department: "Management",
    };
  });

  it("renders Leave Balance card and resolves Ambiguous Employee Picker into a Workload table", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AiCommandCentre />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByLabelText("Open chat without sending"));
    openChatAndSend("How many leaves do I have left?");
    expect(screen.getByTestId("ziel-ai-leave-card")).toBeInTheDocument();
    expect(screen.getByText("Annual leave remaining")).toBeInTheDocument();

    openChatAndSend("What is Ahmed working on?");
    expect(screen.getByTestId("ziel-ai-choice-card")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Ahmed Khan"));
    expect(screen.getByTestId("ziel-ai-work-card")).toBeInTheDocument();
    expect(screen.getByText("Sprint delivery and planning")).toBeInTheDocument();
  });

  it("renders Staffing Recommendation and Leave Impact planning cards for Admin", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AiCommandCentre />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByLabelText("Open chat without sending"));
    openChatAndSend(
      "Plan a new project called Customer Portal for ABC Limited. Recommend the best team for UI design, API development, QA and delivery management."
    );
    expect(screen.getByTestId("ziel-ai-staffing-card")).toBeInTheDocument();
    expect(screen.getByText("Recommended project team")).toBeInTheDocument();

    openChatAndSend("What impact will Ali’s pending leave request have on CaptainGo?");
    expect(screen.getByTestId("ziel-ai-leave-impact-card")).toBeInTheDocument();
    expect(screen.getByText("Leave impact assessment")).toBeInTheDocument();
  });

  it("renders Access Denied error card with clickable recovery suggestion for Employee", () => {
    mockAuthState.profile = {
      id: "emp-p5-worker",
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
    openChatAndSend("How many leaves does Ayesha have left?");

    expect(screen.getByTestId("ziel-ai-denied-card")).toBeInTheDocument();
    expect(screen.getByText("INFORMATION_ACCESS_DENIED")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /View my leave balance/i }));
    expect((screen.getByLabelText("Enter your command") as HTMLTextAreaElement).value).toBe(
      "How many leaves do I have left?"
    );
  });
});
