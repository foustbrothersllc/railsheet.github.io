"use client";

import { cn } from "@/lib/utils";
import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";

/**
 * A password field with a show/hide toggle. Takes the same props as a normal
 * <input> (minus `type`), so each form keeps its own sizing and styling — the
 * auth pages and the change-password modal size their inputs differently.
 *
 * Call sites should use `pl-*` rather than `px-*` for horizontal padding: this
 * adds `pr-11` to leave room for the icon, and mixing it with `px-*` leaves the
 * winner down to the order Tailwind happens to emit the two rules in.
 */
type PasswordInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">;

export function PasswordInput({ className, disabled, ...props }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const label = visible ? "Hide password" : "Show password";

  return (
    <div className="relative">
      <input
        {...props}
        disabled={disabled}
        type={visible ? "text" : "password"}
        className={cn(className, "pr-11")}
      />
      <button
        // Explicitly a button: inside a <form> the default is "submit", so
        // without this, revealing the password would submit the form.
        type="button"
        onClick={() => setVisible((v) => !v)}
        disabled={disabled}
        aria-label={label}
        aria-pressed={visible}
        title={label}
        className="absolute right-0 top-0 h-full w-11 flex items-center justify-center rounded-r-card text-yard-muted hover:text-yard-text focus:text-yard-text outline-none disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}
