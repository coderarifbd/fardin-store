import { Suspense } from "react";
import { UsersTable } from "@/components/tables/users-table";
import { requirePageRole } from "@/lib/auth-helpers";
import { listUsers } from "@/lib/services/user";

async function UsersContent() {
  const currentUser = await requirePageRole("OWNER");
  const users = await listUsers();

  return <UsersTable users={users} currentUserId={currentUser.id} />;
}

export default function UsersPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-64 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <UsersContent />
    </Suspense>
  );
}
