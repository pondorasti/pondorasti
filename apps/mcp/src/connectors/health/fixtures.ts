/**
 * Synthetic Health Auto Export payloads in the documented v2 format (no real health
 * data: this repository is public). Times are America/Los_Angeles, PST (-0800).
 */

const WATCH = "Test Apple Watch"
const SCALE = "Test Scale"

/** Minute timestamps in HAE's format, starting at a local PST time. */
function minutes(start: string, count: number) {
  const [date, time] = start.split(" ")
  const base = Date.parse(`${date}T${time}-08:00`)
  return Array.from({ length: count }, (_, i) => {
    const local = new Date(base + i * 60_000 - 8 * 3600_000).toISOString()
    return `${local.slice(0, 10)} ${local.slice(11, 19)} -0800`
  })
}

export const metricsPayload = {
  data: {
    metrics: [
      {
        name: "weight_body_mass",
        units: "lb",
        data: [
          { qty: 117.8, date: "2026-11-30 08:54:00 -0800", source: SCALE },
          // A re-weigh three minutes later replaces the first reading.
          { qty: 117.6, date: "2026-11-30 08:57:00 -0800", source: SCALE },
          { qty: 119, date: "2026-11-30 18:10:00 -0800", source: SCALE },
          // Only an afternoon reading: no morning weight that day.
          { qty: 118.2, date: "2026-12-01 13:05:00 -0800", source: SCALE }
        ]
      },
      {
        name: "basal_energy_burned",
        units: "kJ",
        data: [
          { qty: 3347.2, date: "2026-11-29 06:00:00 -0800", source: WATCH },
          { qty: 3179.84, date: "2026-11-29 18:00:00 -0800", source: WATCH },
          { qty: 3765.6, date: "2026-11-30 12:00:00 -0800", source: WATCH },
          { qty: 6694.4, date: "2026-12-01 12:00:00 -0800", source: WATCH }
        ]
      },
      {
        name: "active_energy",
        units: "kcal",
        data: [
          { qty: 300, date: "2026-11-29 07:10:00 -0800", source: WATCH },
          { qty: 250.4, date: "2026-11-29 17:00:00 -0800", source: WATCH },
          { qty: 400, date: "2026-11-30 10:00:00 -0800", source: WATCH },
          { qty: 50, date: "2026-12-01 10:00:00 -0800", source: WATCH }
        ]
      },
      {
        name: "step_count",
        units: "count",
        data: [
          // 23:59 PST on 11-30 is already 12-01 in UTC; it must count for 11-30.
          { qty: 100, date: "2026-11-30 23:59:00 -0800", source: `${WATCH}|Test iPhone` },
          { qty: 50, date: "2026-12-01 00:00:00 -0800", source: `${WATCH}|Test iPhone` },
          { qty: 25, date: "2026-12-01 00:01:00 -0800", source: WATCH }
        ]
      },
      {
        name: "heart_rate",
        units: "count/min",
        data: [
          { Min: 52, Avg: 58, Max: 64, date: "2026-11-30 03:00:00 -0800", source: WATCH },
          { Min: 90, Avg: 120, Max: 150, date: "2026-11-30 07:00:00 -0800", source: WATCH }
        ]
      },
      {
        name: "blood_pressure",
        units: "mmHg",
        data: [
          { systolic: 118, diastolic: 76, date: "2026-11-30 09:00:00 -0800", source: "Test Cuff" }
        ]
      },
      {
        name: "walking_running_distance",
        units: "mi",
        data: [{ qty: 1, date: "2026-11-30 12:00:00 -0800", source: WATCH }]
      },
      {
        name: "sleep_analysis",
        units: "hr",
        data: [
          ["Core", "2026-11-30 23:10:00", "2026-12-01 01:10:00", WATCH],
          ["Deep", "2026-12-01 01:10:00", "2026-12-01 02:00:00", WATCH],
          ["REM", "2026-12-01 02:00:00", "2026-12-01 03:00:00", WATCH],
          ["Awake", "2026-12-01 03:00:00", "2026-12-01 03:10:00", WATCH],
          ["Core", "2026-12-01 03:10:00", "2026-12-01 06:40:00", WATCH],
          ["In Bed", "2026-11-30 22:50:00", "2026-12-01 06:55:00", "Test iPhone"],
          ["Asleep", "2026-11-30 23:30:00", "2026-12-01 05:30:00", "Test Sleep App"]
        ].map(([value, start, end, source]) => ({
          start: `${start} -0800`,
          end: `${end} -0800`,
          startDate: `${start} -0800`,
          endDate: `${end} -0800`,
          date: `${start} -0800`,
          qty: (Date.parse(end.replace(" ", "T")) - Date.parse(start.replace(" ", "T"))) / 3600_000,
          value,
          source
        }))
      }
    ]
  }
}

/** A 30-minute run with per-minute heart rate and a 1,000-point route. */
const runStart = "2026-11-29 07:00:00"
const route = Array.from({ length: 1000 }, (_, i) => ({
  latitude: 47 + i * 0.0001,
  longitude: 8 + i * 0.0001,
  altitude: 400 + (i % 50),
  speed: 3.2,
  course: 45,
  courseAccuracy: 5,
  horizontalAccuracy: 3,
  verticalAccuracy: 2,
  speedAccuracy: 0.5,
  timestamp: new Date(Date.parse("2026-11-29T15:00:00Z") + i * 1800).toISOString()
}))

export const workoutsPayload = {
  data: {
    workouts: [
      {
        id: "W-RUN-1",
        name: "Outdoor Run",
        start: `${runStart} -0800`,
        end: "2026-11-29 07:30:00 -0800",
        duration: 1800,
        location: "Outdoor",
        isIndoor: false,
        source: { name: WATCH, identifier: "com.apple.health.test" },
        activeEnergyBurned: { qty: 320, units: "kcal" },
        totalEnergy: { qty: 380, units: "kcal" },
        distance: { qty: 3.1, units: "mi" },
        elevationUp: { qty: 100, units: "ft" },
        intensity: { qty: 9.1, units: "kcal/hr·kg" },
        temperature: { qty: 50, units: "degF" },
        humidity: { qty: 70, units: "%" },
        heartRate: {
          min: { qty: 110, units: "count/min" },
          avg: { qty: 150, units: "count/min" },
          max: { qty: 172, units: "count/min" }
        },
        heartRateData: minutes(runStart, 30).map((date, i) => ({
          date,
          Min: 110 + i,
          Avg: 120 + i,
          Max: 130 + i,
          units: "count/min",
          source: WATCH
        })),
        heartRateRecovery: minutes("2026-11-29 07:30:00", 2).map((date, i) => ({
          date,
          Min: 140 - i * 20,
          Avg: 145 - i * 20,
          Max: 150 - i * 20,
          units: "count/min",
          source: WATCH
        })),
        stepCount: minutes(runStart, 30).map((date) => ({
          date,
          qty: 170,
          units: "count",
          source: WATCH
        })),
        route,
        metadata: { HKIndoorWorkout: "0" }
      },
      {
        // Version 1 shape: no id, activeEnergy as the total, heart rate as qty, lat/lon.
        name: "Walking",
        start: "2026-11-30 12:00:00 -0800",
        end: "2026-11-30 12:20:00 -0800",
        activeEnergy: { qty: 80, units: "kcal" },
        heartRateData: [{ date: "2026-11-30 12:05:00 -0800", qty: 95, units: "bpm" }],
        route: [
          { lat: 47.1, lon: 8.1, altitude: 410, timestamp: "2026-11-30 12:00:00 -0800" },
          { lat: 47.2, lon: 8.2, altitude: 412, timestamp: "2026-11-30 12:19:00 -0800" }
        ]
      }
    ]
  }
}

export const eventsPayload = {
  data: {
    symptoms: [
      {
        start: "2026-11-30 14:00:00 -0800",
        end: "2026-11-30 16:00:00 -0800",
        name: "Headache",
        severity: "Mild",
        cycleStart: false,
        userEntered: true,
        source: "Health"
      }
    ],
    stateOfMind: [
      {
        id: "SOM-1",
        start: "2026-11-30T20:00:00-08:00",
        end: "2026-11-30T20:00:00-08:00",
        kind: "daily_mood",
        labels: ["calm", "content"],
        associations: ["fitness"],
        valence: 0.5,
        valenceClassification: "pleasant"
      }
    ],
    medications: [
      {
        displayText: "Vitamin D",
        start: "2026-11-30 08:00:00 -0800",
        scheduledDate: "2026-11-30 08:00:00 -0800",
        status: "taken",
        isArchived: false,
        dosage: 1,
        units: "capsule",
        codings: []
      }
    ],
    ecg: [
      {
        start: "2026-11-30 10:00:00 -0800",
        end: "2026-11-30 10:00:30 -0800",
        classification: "Sinus Rhythm",
        averageHeartRate: 62,
        numberOfVoltageMeasurements: 3000,
        samplingFrequency: 512,
        source: WATCH,
        voltageMeasurements: Array.from({ length: 3000 }, (_, i) => ({
          date: 1795975200 + i / 512,
          voltage: Math.round(Math.sin(i / 20) * 300),
          units: "mcV"
        }))
      }
    ],
    heartRateNotifications: [
      {
        heartNotification: "high_heart_rate_notification",
        start: "2026-11-30 11:00:00 -0800",
        end: "2026-11-30 11:10:00 -0800",
        threshold: 120,
        source: { name: WATCH, identifier: "com.apple.health.test" },
        heartRateData: [{ qty: 125, units: "count/min", start: 1795978800, end: 1795978805 }]
      }
    ],
    cycleTracking: [{ name: "Menstrual Flow", start: "2026-11-30 00:00:00 -0800", value: "Light" }],
    futureType: [{ start: "2026-11-30 09:00:00 -0800", name: "Something new", score: 7 }]
  }
}
