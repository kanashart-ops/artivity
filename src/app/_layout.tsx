
import { Stack } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';

import { initializeDatabase } from '@/database/migrations';
import { seedNov27Workout } from '@/database/seed-nov27-workout';
import type { SQLiteDatabase } from 'expo-sqlite';

async function initializeArtivity(db: SQLiteDatabase): Promise<void> {
  await initializeDatabase(db);
  await seedNov27Workout(db);
}

export default function RootLayout() {
  return (
    <SQLiteProvider
      databaseName="artivity.db"
      onInit={initializeArtivity}
    >
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
      </Stack>
    </SQLiteProvider>
  );
}
