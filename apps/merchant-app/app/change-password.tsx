import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Button, Field, Notice, Screen, TopBar } from '../components/ui';
import { api, errorMessage } from '../lib/api';

export default function ChangePasswordScreen() {
  const router = useRouter();
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setError(null);
    if (newPassword.length < 8) return setError('Password must be at least 8 characters.');
    if (newPassword !== confirm) return setError('The two passwords do not match.');
    setBusy(true);
    try {
      await api('/merchant/me/password', { body: { currentPassword, newPassword } });
      setDone(true);
      setTimeout(() => router.back(), 900);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button label="Change password" onPress={save} loading={busy} disabled={!currentPassword || !newPassword || !confirm || done} />}>
      <TopBar title="Change password" />
      {error ? <Notice tone="error" message={error} /> : null}
      {done ? <Notice tone="success" message="Password changed." /> : null}
      <Field label="Current password" secureTextEntry value={currentPassword} onChangeText={setCurrent} autoComplete="current-password" />
      <Field label="New password" secureTextEntry value={newPassword} onChangeText={setNew} hint="At least 8 characters" autoComplete="new-password" />
      <Field label="Confirm new password" secureTextEntry value={confirm} onChangeText={setConfirm} autoComplete="new-password" />
    </Screen>
  );
}
