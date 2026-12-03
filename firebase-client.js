import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getFirestore, collection, getDocs, doc, getDoc, addDoc, setDoc, deleteDoc,
  query, orderBy, serverTimestamp, writeBatch
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import {
  getStorage, ref as storageRef, uploadBytes, getDownloadURL, deleteObject
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js';

// Web app configuration copied from Firebase Console > Project settings > Your apps.
const firebaseConfig = {
  apiKey: 'AIzaSyAJeXGHPjPrTCWeHG_yR5_adpCpZU4V6bY',
  authDomain: 'ebuletin-63dac.firebaseapp.com',
  projectId: 'ebuletin-63dac',
  storageBucket: 'ebuletin-63dac.firebasestorage.app',
  messagingSenderId: '912807297410',
  appId: '1:912807297410:web:18656301d1cdf982d14f9b',
  measurementId: 'G-MNXL4H7YVW'
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);

export function subscribeAuth(callback) {
  return onAuthStateChanged(auth, callback);
}

export async function signIn(email, password) {
  return (await signInWithEmailAndPassword(auth, email.trim(), password)).user;
}

export async function logOut() {
  await signOut(auth);
}

export async function isStaff(user) {
  if (!user) return false;
  const staffDoc = await getDoc(doc(db, 'staff', user.uid));
  return staffDoc.exists();
}

export async function getActivities() {
  const result = await getDocs(query(collection(db, 'activities'), orderBy('tarikh', 'desc')));
  return result.docs.map(item => ({ id: item.id, ...item.data() }));
}

export async function saveActivity(id, values) {
  if (id) {
    await setDoc(doc(db, 'activities', id), { ...values, updatedAt: serverTimestamp() }, { merge: true });
    return id;
  }
  const result = await addDoc(collection(db, 'activities'), {
    ...values,
    likes: 0,
    gambarUrls: '',
    createdAt: serverTimestamp()
  });
  return result.id;
}

export async function removeActivity(id) {
  await deleteDoc(doc(db, 'activities', id));
}

export async function getFeedback() {
  const result = await getDocs(query(collection(db, 'feedback'), orderBy('createdAt', 'desc')));
  return result.docs.map(item => ({ id: item.id, ...item.data() }));
}

export async function saveFeedback(payload) {
  await addDoc(collection(db, 'feedback'), { ...payload, createdAt: serverTimestamp() });
}

export async function getEditions() {
  const result = await getDocs(collection(db, 'editions'));
  return Object.fromEntries(result.docs.map(item => [item.id, item.data().url || '']));
}

export async function removeEdition(key) {
  await deleteDoc(doc(db, 'editions', key));
}

// SPaDe.html stores activity dates as `mula` and `tamat`.
export async function getSpadeActivities() {
  const result = await getDocs(query(collection(db, 'activities'), orderBy('mula', 'desc')));
  return result.docs.map(item => ({ id: item.id, ...item.data() }));
}

export async function addSpadeActivity(values) {
  const { images = [], ...record } = values;
  const activityRef = doc(collection(db, 'activities'));
  const uploadedRefs = [];
  try {
    const imageUrls = [];
    for (const [index, image] of images.entries()) {
      const response = await fetch(image.data);
      const blob = await response.blob();
      const imageRef = storageRef(storage, `activities/${activityRef.id}/${index + 1}.jpg`);
      await uploadBytes(imageRef, blob, { contentType: 'image/jpeg' });
      uploadedRefs.push(imageRef);
      imageUrls.push(await getDownloadURL(imageRef));
    }
    await setDoc(activityRef, {
      ...record,
      tarikh: record.mula,
      pic: imageUrls.join('\n'),
      likes: 0,
      createdAt: serverTimestamp()
    });
    return activityRef.id;
  } catch (error) {
    await Promise.allSettled(uploadedRefs.map(imageRef => deleteObject(imageRef)));
    throw error;
  }
}

export async function updateSpadeActivity(id, values) {
  await setDoc(doc(db, 'activities', id), { ...values, tarikh: values.mula, updatedAt: serverTimestamp() }, { merge: true });
}

export async function deleteSpadeActivity(id) {
  await deleteDoc(doc(db, 'activities', id));
}

export async function importLegacyActivities(records) {
  if (!await isStaff(auth.currentUser)) throw new Error('Log masuk sebagai staf SPaDe diperlukan untuk import.');
  const existing = await getDocs(collection(db, 'activities'));
  const existingIds = new Set(existing.docs.map(item => item.id));
  const fresh = records.filter(record => !existingIds.has(record.id));
  for (let offset = 0; offset < fresh.length; offset += 400) {
    const batch = writeBatch(db);
    fresh.slice(offset, offset + 400).forEach(record => {
      const { id, ...data } = record;
      batch.set(doc(db, 'activities', id), { ...data, createdAt: serverTimestamp() });
    });
    await batch.commit();
  }
  return { imported: fresh.length, skipped: records.length - fresh.length };
}

export async function getSpadeFeedback() {
  const result = await getDocs(query(collection(db, 'feedback'), orderBy('createdAt', 'desc')));
  return result.docs.map(item => {
    const data = item.data();
    return { id: item.id, nama: data.name, penarafan: data.rating, ulasan: data.text, tarikh: data.tarikh };
  });
}

export async function addSpadeFeedback(payload) {
  await addDoc(collection(db, 'feedback'), {
    name: payload.nama,
    rating: Number(payload.penarafan),
    text: payload.ulasan,
    tarikh: new Date().toLocaleDateString('ms-MY'),
    createdAt: serverTimestamp()
  });
}
