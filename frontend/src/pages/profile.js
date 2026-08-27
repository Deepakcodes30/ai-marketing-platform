import { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetMeQuery,
  useUpdateProfileMutation,
  useChangePasswordMutation,
} from '../store/api/userApi';
import { useGetOrganizationQuery } from '../store/api/organizationApi';
import AppLayout from '../components/layout/AppLayout';
import TextField from '../components/common/TextField';
import Button from '../components/common/Button';
import FormError from '../components/common/FormError';
import Notice from '../components/common/Notice';
import Spinner from '../components/common/Spinner';
import { useAuthGuard } from '../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../hooks/useWorkspaceGuard';

export default function ProfilePage() {
  const { isLoading: authLoading, status } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data } = useGetMeQuery(undefined, { skip: status !== 'authenticated' });
  const { data: orgData } = useGetOrganizationQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });

  const [name, setName] = useState('');
  const [updateProfile, { isLoading: savingProfile, isSuccess: profileSaved }] =
    useUpdateProfileMutation();

  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '' });
  const [changePassword, { isLoading: savingPassword, error: passwordError, isSuccess: passwordSaved }] =
    useChangePasswordMutation();

  useEffect(() => {
    if (data?.user?.name) setName(data.user.name);
  }, [data]);

  if (authLoading || workspaceLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const handleProfileSubmit = async (e) => {
    e.preventDefault();
    await updateProfile({ name });
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    try {
      await changePassword(passwordForm).unwrap();
      setPasswordForm({ currentPassword: '', newPassword: '' });
    } catch {
      // surfaced via passwordError
    }
  };

  return (
    <AppLayout user={data?.user} workspaceName={orgData?.organization?.name}>
      <h1 className="font-display text-2xl font-bold text-ink-900">Profile</h1>

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 font-display text-lg font-semibold">Basic info</h2>
          <form onSubmit={handleProfileSubmit} className="flex flex-col gap-4">
            {profileSaved && <Notice message="Profile updated." />}
            <TextField id="name" label="Full name" value={name} onChange={(e) => setName(e.target.value)} required />
            <TextField id="email" label="Email" value={data?.user?.email || ''} disabled />
            <Button type="submit" isLoading={savingProfile} className="w-fit">
              Save changes
            </Button>
          </form>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 font-display text-lg font-semibold">Change password</h2>
          <form onSubmit={handlePasswordSubmit} className="flex flex-col gap-4">
            {passwordSaved && <Notice message="Password updated." />}
            <FormError message={passwordError?.data?.message} />
            <TextField
              id="currentPassword"
              type="password"
              label="Current password"
              value={passwordForm.currentPassword}
              onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
              required
            />
            <TextField
              id="newPassword"
              type="password"
              label="New password"
              value={passwordForm.newPassword}
              onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
              required
            />
            <Button type="submit" isLoading={savingPassword} className="w-fit">
              Update password
            </Button>
          </form>
        </div>
      </div>
    </AppLayout>
  );
}
