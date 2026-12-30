"use client";

import { Modal } from "@/components/ui/Modal";
import { UserRow } from "@/components/UserRow";
import { Profile } from "@/lib/types";
import { Search, X } from "lucide-react";
import { useEffect, useRef } from "react";

interface OfflineUsersModalProps {
  open: boolean;
  onClose: () => void;
  /** Every approved user — online and offline alike. */
  users: Profile[];
  /** Who's on the presence channel right now, for the green dot. */
  onlineIds: Set<string>;
  currentProfileId: string;
  /** Held by the parent so it survives opening someone's details and coming
   * back. Cleared there when the popup is opened fresh from the sidebar. */
  query: string;
  onQueryChange: (q: string) => void;
  onEdit: (user: Profile) => void;
  onToggleAdmin: (e: React.MouseEvent, user: Profile) => void;
}

/**
 * Searchable list of the whole roster. The sidebar still shows who's on right
 * now, but searching has to reach everyone — looking someone up shouldn't
 * depend on whether they happen to be logged in at that moment.
 */
export function OfflineUsersModal({
  open,
  onClose,
  users,
  onlineIds,
  currentProfileId,
  query,
  onQueryChange,
  onEdit,
  onToggleAdmin,
}: OfflineUsersModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [open]);

  const q = query.trim().toLowerCase();
  const matches = users.filter((u) => {
    if (q === "") return true;
    return (
      `${u.first_name} ${u.last_name}`.toLowerCase().includes(q) ||
      u.employee_id.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q)
    );
  });

  // Alphabetical by last name — a roster you scan by eye, not a feed.
  const sorted = [...matches].sort((a, b) =>
    `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`)
  );

  return (
    <Modal open={open} onClose={onClose} title={`All Drivers (${users.length})`}>
      <div className="relative mb-3">
        <Search
          size={16}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-yard-faint pointer-events-none"
        />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Search name or employee ID"
          className="w-full h-11 pl-9 pr-9 rounded-card bg-yard-panel border border-yard-border text-sm text-yard-text outline-none focus:border-amber"
        />
        {query && (
          <button
            onClick={() => {
              onQueryChange("");
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7 flex items-center justify-center rounded-full text-yard-faint hover:text-yard-text"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="space-y-1.5 max-h-[55vh] overflow-y-auto scrollbar-hidden">
        {sorted.length === 0 && (
          <p className="text-sm text-yard-faint px-1 py-8 text-center">
            {users.length === 0 ? "No drivers yet." : `No one matches "${query.trim()}".`}
          </p>
        )}
        {sorted.map((u) => (
          <UserRow
            key={u.id}
            user={u}
            isOnline={onlineIds.has(u.id)}
            isSelf={u.id === currentProfileId}
            onEdit={() => onEdit(u)}
            onToggleAdmin={(e) => onToggleAdmin(e, u)}
          />
        ))}
      </div>
    </Modal>
  );
}
