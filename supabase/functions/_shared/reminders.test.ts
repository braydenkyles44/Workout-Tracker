import { dueReminders, localDateAndTime } from "./reminders.ts";

const preferences = {
  enabled: true,
  streak: true,
  meal: true,
  water: false,
  waterStart: "09:00",
  waterEnd: "19:00",
  waterInterval: 2,
};

Deno.test("reminders are due only in the five-minute delivery window", () => {
  const accountData = { state: { workoutsByDate: {}, nutritionByDate: {} } };
  const date = "2026-06-01";
  const due = dueReminders(preferences, accountData, date, 20 * 60 + 2, {});
  const late = dueReminders(preferences, accountData, date, 20 * 60 + 5, {});

  if (!due.some((reminder) => reminder.id === "streak")) {
    throw new Error("Expected the streak reminder within its delivery window.");
  }
  if (late.some((reminder) => reminder.id === "streak")) {
    throw new Error("The streak reminder must not be sent after its window.");
  }
});

Deno.test("workout, meal, and previously sent reminders are respected", () => {
  const accountData = {
    state: {
      workoutsByDate: { "2026-06-01": [{ id: "workout" }] },
      nutritionByDate: { "2026-06-01": { meals: [{ name: "Lunch" }] } },
    },
  };
  const due = dueReminders(
    preferences,
    accountData,
    "2026-06-01",
    20 * 60 + 1,
    {},
  );
  const alreadySent = dueReminders(
    preferences,
    { state: { workoutsByDate: {}, nutritionByDate: {} } },
    "2026-06-01",
    20 * 60 + 1,
    { streak: "20:00" },
  );

  if (
    due.some((reminder) => reminder.id === "streak" || reminder.id === "meal")
  ) {
    throw new Error(
      "Logged workouts and meals should suppress their reminders.",
    );
  }
  if (alreadySent.some((reminder) => reminder.id === "streak")) {
    throw new Error(
      "A sent reminder must not be sent again in the same window.",
    );
  }
});

Deno.test("reminder date and time follow the device time zone", () => {
  const local = localDateAndTime(
    "America/Los_Angeles",
    new Date("2026-06-01T03:00:00Z"),
  );

  if (local.date !== "2026-05-31" || local.minutes !== 20 * 60) {
    throw new Error("Expected the local date and time to use the device zone.");
  }
});
