import { BookingError } from '@/lib/appointments';
import { Alert } from 'react-native';

/**
 * Tells someone that what they tapped didn't work, and logs why. It's nearly always the connection.
 * A BookingError already says what's wrong, so its own words are shown instead.
 */
export function showError(where: string, error: unknown, title = 'That didn’t work') {
  if (error instanceof BookingError) return Alert.alert(title, error.message);
  console.error(`${where} error:`, error);
  Alert.alert(title, 'Please check your connection and try again.');
}
