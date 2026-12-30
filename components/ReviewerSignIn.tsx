import { Button, ui } from '@/components/ui';
import { Polished } from '@/constants/theme';
import { signInAsReviewer } from '@/lib/review';
import React, { useState } from 'react';
import { Alert, Text, TextInput, View } from 'react-native';

/** Username and password for Apple's reviewers. Students use Google. */
export default function ReviewerSignIn({ onBack }: { onBack: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const signIn = async () => {
    setLoading(true);
    try {
      await signInAsReviewer(username, password); // the auth guard in _layout.tsx opens the app
    } catch (error: any) {
      const wrong = error.code === 'functions/permission-denied';
      if (!wrong) console.error('Reviewer sign-in error:', error);
      Alert.alert('Couldn’t sign in', wrong ? 'Check the username and password.' : 'Please check your connection and try again.');
      setLoading(false);
    }
  };

  return (
    <View>
      <Text style={[ui.body, { marginBottom: Polished.spacing.lg }]}>For Apple’s app reviewers. Students, please go back and use Google.</Text>
      <TextInput
        style={ui.input}
        placeholder="Username"
        placeholderTextColor={Polished.colors.textMuted}
        value={username}
        onChangeText={setUsername}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <TextInput
        style={ui.input}
        placeholder="Password"
        placeholderTextColor={Polished.colors.textMuted}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
      />
      <Button title="Sign in" loading={loading} disabled={!username.trim() || !password.trim()} onPress={signIn} />
      <Button variant="secondary" title="Back" disabled={loading} onPress={onBack} style={{ marginTop: Polished.spacing.sm }} />
    </View>
  );
}
