"use client";

import { EditUserModal } from "@/components/EditUserModal";
import { OfflineUsersModal } from "@/components/OfflineUsersModal";
import { PROTECTED_EMAIL, UserRow } from "@/components/UserRow";
import { createClient } from "@/lib/supabase/client";
import { usePresence } from "@/hooks/usePresence";
import { Profile } from "@/lib/types";
import { useEffect, useState, useRef } from "react";

interface UserSidebarProps {
  currentProfile: Profile;
}

export function UserSidebar({ currentProfile }: UserSidebarProps) {
  const supabase = createClient();
  const [users, setUsers] = useState<Profile[]>([]);
  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [showOffline, setShowOffline] = useState(false);
  // Lifted out of the popup so the search survives a trip into someone's
  // details and back.
  const [rosterQuery, setRosterQuery] = useState("");
  // True while a details card was opened from the roster, so closing it
  // returns there instead of dumping you back on the board.
  const [cameFromRoster, setCameFromRoster] = useState(false);
  const onlineIds = usePresence(currentProfile);
  const debounceRef = useRef<NodeJS.Timeout | null>(null);
  const lastDataRef = useRef<string>("");

  useEffect(() => {
    let mounted = true;

    async function load() {
      const { data } = await supabase
        .from("profiles")
        .select("*")
        .order("is_approved", { ascending: true })
        .order("created_at", { ascending: false });
      
      if (mounted && data) {
        const dataString = JSON.stringify(data);
        if (dataString !== lastDataRef.current) {
          lastDataRef.current = dataString;
          setUsers(data as Profile[]);
        }
      }
    }

    load();

    const channel = supabase
      .channel("profiles-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "profiles" },
        () => {
          if (debounceRef.current) {
            clearTimeout(debounceRef.current);
          }
          
          debounceRef.current = setTimeout(() => {
            load();
          }, 300);
        }
      )
      .subscribe();

    return () => {
      mounted = false;
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pending = users.filter((u) => !u.is_approved);
  const active = users.filter((u) => u.is_approved);
  // The sidebar only ever lists who's on right now, so it stays short. Everyone
  // else lives in the searchable popup rather than one long scrolling roster.
  const online = active.filter((u) => onlineIds.has(u.id));

  /** Opening someone's details closes the popup so two modals never stack —
   * closeDetails puts it back, search and all. */
  function editUser(user: Profile) {
    if (showOffline) setCameFromRoster(true);
    setShowOffline(false);
    setEditingUser(user);
  }

  function closeDetails() {
    setEditingUser(null);
    if (cameFromRoster) {
      setCameFromRoster(false);
      setShowOffline(true);
    }
  }

  async function approve(id: string, asAdmin: boolean) {
    await supabase
      .from("profiles")
      .update({ is_approved: true, is_admin: asAdmin })
      .eq("id", id);
  }

  async function toggleAdmin(e: React.MouseEvent, user: Profile) {
    e.stopPropagation();
    if (user.email.toLowerCase() === PROTECTED_EMAIL) return;
    await supabase.from("profiles").update({ is_admin: !user.is_admin }).eq("id", user.id);
  }

  async function logoutUser(e: React.MouseEvent, userId: string) {
    e.stopPropagation();
    // Note: Logout via API route (implement in app/api/logout-user/route.ts)
    // For now, just opens edit modal which has logout capability
  }

  return (
    <aside className="w-full lg:w-[320px] shrink-0 border-l border-yard-border flex flex-col min-h-0">
      <div className="px-4 py-3.5 border-b border-yard-border shrink-0">
        <h2 className="font-display text-sm uppercase tracking-widest text-yard-muted">Users</h2>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-hidden px-3 py-3 space-y-4">
        {pending.length > 0 && (
          <div>
            <p className="text-xs uppercase tracking-wide text-amber px-1 mb-2">
              Pending Approval ({pending.length})
            </p>
            <div className="space-y-2">
              {pending.map((u) => (
                <div
                  key={u.id}
                  className="bg-amber/5 border border-amber/25 rounded-card px-3 py-2.5"
                >
                  <p className="text-sm font-medium text-yard-text truncate">
                    {u.first_name} {u.last_name}
                  </p>
                  <p className="text-xs text-yard-muted truncate">
                    {u.email} · #{u.employee_id}
                  </p>
                  <div className="flex gap-2 mt-2">
                    <button
                      onClick={() => approve(u.id, false)}
                      className="flex-1 h-8 rounded-md bg-okay/15 text-okay text-xs font-semibold hover:bg-okay/25"
                    >
                      Approve Driver
                    </button>
                    <button
                      onClick={() => approve(u.id, true)}
                      className="flex-1 h-8 rounded-md bg-amber/15 text-amber text-xs font-semibold hover:bg-amber/25"
                    >
                      Approve Admin
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between px-1 mb-2">
            <p className="text-xs uppercase tracking-wide text-yard-faint">
              Active Now ({online.length})
            </p>
            <button
              onClick={() => {
                setRosterQuery("");
                setShowOffline(true);
              }}
              className="text-[11px] font-semibold uppercase tracking-wide text-amber hover:underline"
            >
              All Drivers ({active.length})
            </button>
          </div>
          <div className="space-y-1.5">
            {online.length === 0 && (
              <p className="text-sm text-yard-faint px-1 py-6 text-center">
                No one&apos;s active right now.
              </p>
            )}
            {online.map((u) => (
              <UserRow
                key={u.id}
                user={u}
                isOnline
                isSelf={u.id === currentProfile.id}
                onEdit={() => editUser(u)}
                onToggleAdmin={(e) => toggleAdmin(e, u)}
              />
            ))}
          </div>
        </div>
      </div>

      <OfflineUsersModal
        open={showOffline}
        onClose={() => setShowOffline(false)}
        query={rosterQuery}
        onQueryChange={setRosterQuery}
        users={active}
        onlineIds={onlineIds}
        currentProfileId={currentProfile.id}
        onEdit={editUser}
        onToggleAdmin={toggleAdmin}
      />
      <EditUserModal user={editingUser} onClose={closeDetails} />
    </aside>
  );
}
