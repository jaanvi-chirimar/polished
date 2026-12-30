import { firebaseConfig } from '@/firebase/config';
import * as WebBrowser from 'expo-web-browser';
import { Alert } from 'react-native';

const PATHS = { help: '', terms: 'terms', privacy: 'privacy' };

/** Opens one of the web pages in site/, on top of the app. */
export function openPage(page: keyof typeof PATHS) {
  WebBrowser.openBrowserAsync(`https://${firebaseConfig.authDomain}/${PATHS[page]}`).catch((error) => {
    console.error('Open page error:', error);
    Alert.alert('Couldn’t open the page', 'Please try again.');
  });
}
