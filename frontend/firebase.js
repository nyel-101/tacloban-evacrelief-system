import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyCE4Mp_YG1UeLy9lGTZxPKVbou2usFpsoA",
  authDomain: "tacloban-evac-relief.firebaseapp.com",
  projectId: "tacloban-evac-relief",
  storageBucket: "tacloban-evac-relief.firebasestorage.app",
  messagingSenderId: "484812236888",
  appId: "1:484812236888:web:68e0abdd92c8c0c2bb822d",
  measurementId: "G-4Y9MJG05ED",
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
