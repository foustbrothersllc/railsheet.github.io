"use client";

import { Profile } from "@/lib/types";
import { cn, initials } from "@/lib/utils";
import { LogOut } from "lucide-react";

export const PROTECTED_EMAIL = "foustbrothersllc@gmail.com";

interface UserRowProps {
  user: Profile;
  isOnline: boolean;
  /** The signed-in admin's own row gets no action buttons. */
  isSelf: boolean;
  onEdit: () => void;
  onToggleAdmin: (e: React.MouseEvent) => void;
}

/**
 * One person in a list — avatar, presence dot, name, role pill and edit button.
 * Shared by the Users sidebar and the offline roster popup so the two render
 * identically instead of drifting apart.
 */
export function UserRow({ user, isOnline, isSelf, onEdit, onToggleAdmin }: UserRowProps) {
  const isProtected = user.email.toLowerCase() === PROTECTED_EMAIL;

  return (
    <div className="flex items-center gap-3 px-2 py-2 rounded-card hover:bg-yard-panel group">
      <button onClick={onEdit} className="flex-1 min-w-0 flex items-center gap-3 text-left">
        <div className="relative shrink-0">
          <div className="h-9 w-9 rounded-full bg-yard-panel border border-yard-border flex items-center justify-center text-xs font-semibold text-yard-muted">
            {initials(user.first_name, user.last_name)}
          </div>
          <span
            className={cn(
              "absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-yard-bg",
              isOnline ? "bg-okay animate-pulseSlow" : "bg-yard-faint"
            )}
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-yard-text truncate">
            {user.first_name} {user.last_name}
          </p>
          <p className="text-xs text-yard-faint truncate">
            {isOnline ? "Active now" : "Offline"} · #{user.employee_id}
          </p>
        </div>
      </button>
      {!isSelf && (
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={onToggleAdmin}
            title={isProtected ? "This account cannot be changed" : undefined}
            className={cn(
              "text-[10px] font-semibold uppercase tracking-wide px-2 py-1 rounded-full border",
              user.is_admin
                ? "text-amber border-amber/40 bg-amber/10"
                : "text-yard-faint border-yard-border",
              isProtected && "opacity-60 cursor-not-allowed"
            )}
          >
            {user.is_admin ? "Admin" : "Driver"}
          </button>
          <button
            onClick={onEdit}
            title="Logout user"
            className="h-7 w-7 flex items-center justify-center rounded-full text-yard-muted hover:text-danger hover:bg-danger/10"
          >
            <LogOut size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
