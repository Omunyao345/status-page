import express from "express";
import fetch from "node-fetch";

const app = express();
const port = 3000;

const systems = {
  hiskenya: "https://hiskenya.org",
  testhiskenya: "https://test.hiskenya.org",
  kmhfl: "https://kmhfl.health.go.ke/",
  histracker: "https://histracker.health.go.ke",
  elearning: "https://elearning.health.go.ke/",
  pharmacyreporting: "https://pharmacyreporting.uonbi.ac.ke",
};

let uptimeData = {
  hiskenya: [],
  testhiskenya: [],
  kmhfl: [],
  histracker: [],
  elearning: [],
  pharmacyreporting: [],
};

// Keep last 30 days (in seconds)
const MAX_DATA_POINTS = 30 * 24 * 60 * 60;

// Helper to check if system is online
async function checkSystem(url) {
  try {
    const response = await fetch(url, { method: "HEAD", timeout: 5000 });
    if (response.ok) return 100;
    return 0;
  } catch {
    return 0;
  }
}

// Add data point, keeping max size limit
function addDataPoint(system, uptime) {
  const now = Math.floor(Date.now() / 1000); // seconds
  uptimeData[system].push({ time: now, uptime });
  // Remove old data points (older than 30 days)
  while (
    uptimeData[system].length > 0 &&
    uptimeData[system][0].time < now - MAX_DATA_POINTS
  ) {
    uptimeData[system].shift();
  }
}

// Perform checks for all systems
async function performChecks() {
  const checks = Object.entries(systems).map(async ([key, url]) => {
    const uptime = await checkSystem(url);
    addDataPoint(key, uptime);
  });
  await Promise.all(checks);
}

// Aggregate average uptime in % over a period (seconds)
function avgUptime(system, seconds) {
  const now = Math.floor(Date.now() / 1000);
  const dataPoints = uptimeData[system].filter(
    (point) => point.time >= now - seconds
  );
  if (dataPoints.length === 0) return null;
  const sum = dataPoints.reduce((acc, p) => acc + p.uptime, 0);
  return Math.round(sum / dataPoints.length);
}

// Get current status for a system (last data point)
function currentStatus(system) {
  const data = uptimeData[system];
  if (data.length === 0) return "unknown";
  return data[data.length - 1].uptime === 100 ? "online" : "offline";
}

// Helper to group data points by period (hour/day/week/month)
function groupData(period) {
  // Return object { system: [{ time, uptime }, ...] }
  // Each point represents average uptime in that period

  const now = Math.floor(Date.now() / 1000);

  // Define how to bucket timestamps based on period
  let bucketSeconds;
  switch (period) {
    case "hourly":
      bucketSeconds = 60; // 1-minute buckets for past hour (60 points)
      break;
    case "daily":
      bucketSeconds = 60 * 60; // 1-hour buckets for past day (24 points)
      break;
    case "weekly":
      bucketSeconds = 60 * 60 * 24; // 1-day buckets for past week (7 points)
      break;
    case "monthly":
      bucketSeconds = 60 * 60 * 24; // 1-day buckets for past month (~30 points)
      break;
    default:
      bucketSeconds = 60;
  }

  // Define time range depending on period
  let rangeSeconds;
  switch (period) {
    case "hourly":
      rangeSeconds = 60 * 60; // last hour
      break;
    case "daily":
      rangeSeconds = 60 * 60 * 24; // last day
      break;
    case "weekly":
      rangeSeconds = 60 * 60 * 24 * 7; // last week
      break;
    case "monthly":
      rangeSeconds = 60 * 60 * 24 * 30; // last month
      break;
    default:
      rangeSeconds = 60 * 60;
  }

  // Prepare result
  const result = {};

  for (const sys of Object.keys(systems)) {
    const points = uptimeData[sys].filter(
      (p) => p.time >= now - rangeSeconds && p.time <= now
    );

    // Group points by bucket
    const buckets = {};

    for (const p of points) {
      // Bucket key is timestamp floored to bucketSeconds
      let bucketKey;
      if (period === "monthly") {
        // For monthly, bucket by day start timestamp (0:00)
        const date = new Date(p.time * 1000);
        date.setHours(0, 0, 0, 0);
        bucketKey = Math.floor(date.getTime() / 1000);
      } else if (period === "weekly") {
        // For weekly, bucket by day start timestamp
        const date = new Date(p.time * 1000);
        date.setHours(0, 0, 0, 0);
        bucketKey = Math.floor(date.getTime() / 1000);
      } else {
        // For hourly and daily, bucket by bucketSeconds
        bucketKey = Math.floor(p.time / bucketSeconds) * bucketSeconds;
      }

      if (!buckets[bucketKey]) {
        buckets[bucketKey] = [];
      }
      buckets[bucketKey].push(p.uptime);
    }

    // Average uptime per bucket
    const aggregated = Object.entries(buckets)
      .map(([time, uptimes]) => {
        const sum = uptimes.reduce((a, b) => a + b, 0);
        const avg = Math.round(sum / uptimes.length);
        return { time: Number(time), uptime: avg };
      })
      .sort((a, b) => a.time - b.time);

    result[sys] = aggregated;
  }

  return result;
}

// API endpoints

app.use(express.static("public"));

// Summary API
app.get("/api/summary", (req, res) => {
  const systemsSummary = Object.keys(systems).map((sys) => ({
    system: sys,
    currentStatus: currentStatus(sys),
    avgLastHour: avgUptime(sys, 3600) ?? "N/A",
    avgLastDay: avgUptime(sys, 86400) ?? "N/A",
    avgLastWeek: avgUptime(sys, 604800) ?? "N/A",
    avgLastMonth: avgUptime(sys, 2592000) ?? "N/A",
  }));
  res.json(systemsSummary);
});

// Uptime data API for periods
app.get("/api/uptime/:period", (req, res) => {
  const period = req.params.period;
  if (!["hourly", "daily", "weekly", "monthly"].includes(period)) {
    res.status(400).json({ error: "Invalid period" });
    return;
  }
  const data = groupData(period);
  res.json(data);
});

// Start periodic checks every 1 second
performChecks();
setInterval(performChecks, 1000);

app.listen(port, () => {
  console.log(`Uptime dashboard backend listening at http://localhost:${port}`);
});
