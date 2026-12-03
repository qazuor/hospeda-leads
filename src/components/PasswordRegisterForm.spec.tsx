import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { PASSWORD_MISMATCH, PasswordRegisterForm } from "./PasswordRegisterForm";

const postRegister = vi.hoisted(() => vi.fn());
vi.mock("../endpoints/auth/register_with_password_POST.schema", async importOriginal => ({ ...(await importOriginal<object>()), postRegister }));
vi.mock("../helpers/useAuth", () => ({ useAuth: () => ({ onLogin: vi.fn() }) }));

const fill = (password: string, confirmation: string) => {
  render(<MantineProvider><MemoryRouter><PasswordRegisterForm invitation={{ token: "t".repeat(32), email: "ana@example.com" }}/></MemoryRouter></MantineProvider>);
  const [first, second] = Array.from(document.querySelectorAll<HTMLInputElement>('input[autocomplete="new-password"]'));
  fireEvent.change(screen.getByLabelText(/Nombre completo/), { target: { value: "Ana Pérez" } });
  fireEvent.change(screen.getByLabelText(/Nombre visible/), { target: { value: "Ana" } });
  fireEvent.change(screen.getByLabelText(/Teléfono/), { target: { value: "3442123456" } });
  fireEvent.change(first, { target: { value: password } });
  fireEvent.change(second, { target: { value: confirmation } });
  fireEvent.click(screen.getByRole("button", { name: /Crear usuario e ingresar/ }));
};

describe("PasswordRegisterForm confirmation", () => {
  beforeEach(() => { window.matchMedia = vi.fn().mockImplementation((query: string) => ({ matches: false, media: query, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() })); postRegister.mockResolvedValue({ user: { id: 1 } }); });
  afterEach(() => { vi.clearAllMocks(); });

  it("does not send the form when the repeated password differs", async () => {
    // Arrange + Act
    fill("password123", "password124");
    // Assert
    expect(await screen.findByText(PASSWORD_MISMATCH)).toBeTruthy();
    expect(postRegister).not.toHaveBeenCalled();
  });
  it("sends the form when both passwords match", async () => {
    // Arrange + Act
    fill("password123", "password123");
    // Assert
    await waitFor(() => expect(postRegister).toHaveBeenCalledTimes(1));
  });
});
