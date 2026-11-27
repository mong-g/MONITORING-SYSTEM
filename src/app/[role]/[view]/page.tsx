import { redirect, notFound } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { snapshot } from '@/lib/service';
import Workspace from '@/components/Workspace';
export const dynamic = 'force-dynamic';
const views: Record<string, string[]> = {
  admin: [
    'dashboard',
    'employees',
    'departments',
    'schedules',
    'attendance',
    'leave',
    'audit',
    'settings',
  ],
  concierge: [
    'dashboard',
    'employees',
    'departments',
    'schedules',
    'attendance',
    'leave',
    'audit',
    'settings',
  ],
  employee: ['dashboard', 'schedules', 'attendance', 'leave', 'profile'],
  monitor: ['dashboard', 'availability', 'schedules', 'attendance', 'departments'],
  it: ['dashboard', 'availability', 'schedules', 'attendance', 'departments', 'accounts'],
};
export default async function Portal({
  params,
  searchParams,
}: {
  params: Promise<{
    role: string;
    view: string;
  }>;
  searchParams: Promise<{
    department?: string;
  }>;
}) {
  const { role, view } = await params;
  const user = await currentUser();
  if (!user) redirect('/login');
  if (user.role !== role) redirect(`/${user.role}/dashboard`);
  if (!views[role]?.includes(view)) notFound();
  const department = (await searchParams).department;
  return (
    <Workspace
      initial={{
        ...(await snapshot(user)),
        department_filter: typeof department === 'string' ? department : '',
      }}
      view={view}
    />
  );
}
