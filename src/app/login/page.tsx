import Login from '@/components/Login';
import { currentUser } from '@/lib/auth';
import { redirect } from 'next/navigation';
export const dynamic = 'force-dynamic';
export default async function LoginPage() {
  const user = await currentUser();
  if (user) redirect(`/${user.role}/dashboard`);
  return <Login />;
}
