import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AiCommandCentre } from "../AiCommandCentre";

const mockAuthState = {
  profile: {
    id: "emp-1",
    full_name: "Mustasam Abbasi",
    role: "admin",
    designation: "Administrator",
    department: "Management",
  },
  tenant: {
    id: "t-1",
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

describe("Phase 2 — Global AI Launcher & Workspace Shell", () => {
  beforeEach(() => {
    mockAuthState.isSSA = false;
    mockAuthState.tenant.ai_enabled = true;
    mockAuthState.profile = {
      id: "emp-1",
      full_name: "Mustasam Abbasi",
      role: "admin",
      designation: "Administrator",
      department: "Management",
    };
  });

  it("renders floating launcher on authorised portal pages", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AiCommandCentre />
      </MemoryRouter>
    );

    expect(screen.getByTestId("ziel-ai-launcher")).toBeInTheDocument();
    expect(screen.getByText("Ask Ziel AI")).toBeInTheDocument();
  });

  it("hides launcher when ai_enabled is false for the tenant", () => {
    mockAuthState.tenant.ai_enabled = false;
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AiCommandCentre />
      </MemoryRouter>
    );

    expect(screen.queryByTestId("ziel-ai-launcher")).not.toBeInTheDocument();
  });

  it("hides launcher for Super Admin / /super-admin routes", () => {
    mockAuthState.isSSA = true;
    render(
      <MemoryRouter initialEntries={["/super-admin/dashboard"]}>
        <AiCommandCentre />
      </MemoryRouter>
    );

    expect(screen.queryByTestId("ziel-ai-launcher")).not.toBeInTheDocument();
  });

  it("preserves unsent text when clicking Open chat and returns cleanly via Back to Workspace", () => {
    render(
      <MemoryRouter initialEntries={["/projects"]}>
        <AiCommandCentre />
      </MemoryRouter>
    );

    const quickInput = screen.getByLabelText("Tell Ziel AI what you want to do");
    fireEvent.change(quickInput, { target: { value: "Draft tasks for CaptainGo" } });

    fireEvent.click(screen.getByLabelText("Open chat without sending"));

    expect(screen.getByTestId("ziel-ai-workspace")).toBeInTheDocument();
    const composer = screen.getByLabelText("Enter your command") as HTMLTextAreaElement;
    expect(composer.value).toBe("Draft tasks for CaptainGo");

    // Switch to Action history tab and back
    fireEvent.click(screen.getByRole("button", { name: /Action history/i }));
    expect(screen.getByText("No activity yet")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Conversation/i }));
    expect(screen.getByLabelText("Enter your command")).toBeInTheDocument();

    // Return to workspace
    fireEvent.click(screen.getByRole("button", { name: /Workspace/i }));
    expect(screen.queryByTestId("ziel-ai-workspace")).not.toBeInTheDocument();
    expect(screen.getByTestId("ziel-ai-launcher")).toBeInTheDocument();
  });
});
