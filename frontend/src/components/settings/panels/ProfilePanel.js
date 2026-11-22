// Moved here from its own page (/profile): the Your profile view of Settings > Preferences. The page body is unchanged apart from the page frame, so nothing it did is lost.
import { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetMeQuery,
  useUpdateProfileMutation,
  useChangePasswordMutation,
} from '../../../store/api/userApi';
import { useGetOrganizationQuery } from '../../../store/api/organizationApi';
import TextField from '../../common/TextField';
import Button from '../../common/Button';
import FormError from '../../common/FormError';
import Notice from '../../common/Notice';
import PanelHeader from '../../common/PanelHeader';

export default function ProfilePanel() {
  const status = useSelector((state) => state.auth.status);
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
    <>
      <PanelHeader title="Your profile" description="Your name, and your password." /><div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl bg-white p-6 shadow-sm">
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

        <div className="rounded-2xl bg-white p-6 shadow-sm">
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
    </>
  );
}
