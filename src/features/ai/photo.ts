import * as ImagePicker from 'expo-image-picker';

import { deniedAlert } from '@/features/attachments/storage';
import { tr } from '@/i18n';
import { showActionSheet } from '@/lib/action-sheet';

/** A photo to find tasks in: `base64` (always JPEG) goes to the server, `uri` is shown on the review screen. */
export interface TaskPhoto {
  uri: string;
  base64: string;
}

// base64 is re-encoded as JPEG whatever the source; the file itself may be HEIC, which Claude does not
// take. Half quality keeps text readable and a 12 MP photo at a couple of megabytes.
const OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.5, base64: true };

const toPhoto = (r: ImagePicker.ImagePickerResult): TaskPhoto | null => {
  const a = r.canceled ? null : r.assets[0];
  if (!a) return null;
  if (!a.base64) throw new Error('no image data');
  return { uri: a.uri, base64: a.base64 };
};

async function fromCamera(): Promise<TaskPhoto | null> {
  if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) {
    deniedAlert(tr().photos.noAccessCamera);
    return null;
  }
  return toPhoto(await ImagePicker.launchCameraAsync(OPTIONS));
}

/** The system photo picker shows the library itself: the app gets the chosen photo only, no permission needed. */
async function fromLibrary(): Promise<TaskPhoto | null> {
  return toPhoto(await ImagePicker.launchImageLibraryAsync(OPTIONS));
}

/** «Сделать фото / Выбрать из галереи»; null when closed. `free`: this is the free plan's one photo, say so. */
export function pickTaskPhoto(free: boolean): Promise<TaskPhoto | null> {
  const t = tr();
  return new Promise((resolve, reject) =>
    showActionSheet(
      {
        title: t.aiPhoto.title,
        message: free ? t.aiPhoto.freeOnce : t.aiPhoto.hint,
        options: [t.photos.take, t.photos.library, t.common.cancel],
        cancelButtonIndex: 2,
      },
      (i) => {
        const pick = [fromCamera, fromLibrary][i];
        if (!pick) return resolve(null);
        pick().then(resolve, reject);
      },
    ),
  );
}
