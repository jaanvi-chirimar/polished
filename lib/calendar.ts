import { APPOINTMENT_MINUTES } from '@/lib/time';
import * as Calendar from 'expo-calendar/legacy';
import { Alert, Platform } from 'react-native';

type AppointmentForCalendar = {
  dateTime: Date;
  duration?: number;
  appointmentType?: string;
  note?: string;
};

/**
 * Opens the phone's own "New Event" screen with the appointment filled in.
 * iOS 17 and later need no calendar permission for this; iOS 16 asks first.
 * Resolves true only if the person saved the event.
 */
export async function addAppointmentToCalendar(
  appointment: AppointmentForCalendar,
  techName: string,
  clientName: string,
  address?: string
): Promise<boolean> {
  const startDate = appointment.dateTime;
  const endDate = new Date(startDate.getTime() + (appointment.duration ?? APPOINTMENT_MINUTES) * 60 * 1000);
  const notes = [appointment.appointmentType, appointment.note ? `Notes: ${appointment.note}` : null]
    .filter(Boolean)
    .join('\n');

  try {
    if (Platform.OS === 'ios' && parseInt(Platform.Version, 10) < 17) {
      const { granted } = await Calendar.requestCalendarPermissionsAsync();
      if (!granted) {
        Alert.alert('Calendar access needed', 'Allow calendar access for Polished in Settings to add this booking.');
        return false;
      }
    }
    const result = await Calendar.createEventInCalendarAsync({
      title: `${techName} / ${clientName} Nail Appointment`,
      startDate,
      endDate,
      notes,
      location: address,
    });
    return result.action === Calendar.CalendarDialogResultActions.saved;
  } catch (error) {
    console.error('Add to calendar error:', error);
    Alert.alert('Couldn’t open your calendar', 'Please try again.');
    return false;
  }
}
