export type ReminderPreferences = {
  enabled: boolean;
  streak: boolean;
  meal: boolean;
  water: boolean;
  waterStart: string;
  waterEnd: string;
  waterInterval: number;
};

export type AccountData = {
  state?: {
    workoutsByDate?: Record<string, unknown>;
    nutritionByDate?: Record<string, {
      meals?: unknown[];
      waterMl?: number;
      workoutMinutes?: number;
    }>;
  };
  profile?: {
    targetWeight?: number | string;
    weight?: number | string;
    unit?: string;
  };
};

export function localDateAndTime(timezone: string, now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    minutes: Number(values.hour) * 60 + Number(values.minute),
  };
}

export function dueReminders(
  preferences: ReminderPreferences,
  accountData: AccountData,
  date: string,
  minutes: number,
  previouslySent: Record<string, string>,
) {
  if (!preferences?.enabled) return [];
  const workoutValue = accountData.state?.workoutsByDate?.[date];
  const workouts = Array.isArray(workoutValue) ? workoutValue : [];
  const nutrition = accountData.state?.nutritionByDate?.[date] || {};
  const sent: { id: string; time: string; title: string; body: string }[] = [];
  const addIfDue = (id: string, time: string, title: string, body: string) => {
    const [hours, minute] = time.split(":").map(Number);
    const scheduled = hours * 60 + minute;
    if (
      minutes >= scheduled && minutes < scheduled + 5 &&
      previouslySent[id] !== time
    ) {
      sent.push({ id, time, title, body });
    }
  };

  if (preferences.streak && workouts.length === 0) {
    addIfDue(
      "streak",
      "20:00",
      "Keep your workout habit going",
      "No workout is logged today. If it fits your plan, make time for some movement.",
    );
  }
  if (preferences.meal && !(nutrition.meals || []).length) {
    addIfDue(
      "meal",
      "13:00",
      "Make time for a nourishing meal",
      "Take a break for a balanced meal that supports your day.",
    );
  }
  if (preferences.water) {
    const [startHour, startMinute] = preferences.waterStart.split(":").map(
      Number,
    );
    const [endHour, endMinute] = preferences.waterEnd.split(":").map(Number);
    const start = startHour * 60 + startMinute;
    const end = endHour * 60 + endMinute;
    const profile = accountData.profile || {};
    const weight = Number(profile.targetWeight || profile.weight) || 0;
    const weightKg = weight
      ? (profile.unit === "kg" ? weight : weight * 0.45359237)
      : 0;
    const workoutMinutes = Number(nutrition.workoutMinutes) || 0;
    const waterTarget = weightKg
      ? Math.round(weightKg * 35 + workoutMinutes * (350 / 30))
      : null;
    if (
      end > start && (!waterTarget || Number(nutrition.waterMl) < waterTarget)
    ) {
      for (
        let scheduled = start;
        scheduled <= end;
        scheduled += preferences.waterInterval * 60
      ) {
        const time = `${String(Math.floor(scheduled / 60)).padStart(2, "0")}:${
          String(scheduled % 60).padStart(2, "0")
        }`;
        addIfDue(
          `water-${time}`,
          time,
          "Time for some water",
          "Take a moment to drink a glass of water.",
        );
      }
    }
  }
  return sent;
}
