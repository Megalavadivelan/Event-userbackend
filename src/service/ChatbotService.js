const EventModel = require("../model/EventModel");

const MAX_EVENTS_IN_CONTEXT = 25;
const MAX_EVENTS_IN_RESPONSE = 8;
const MAX_DESCRIPTION_LENGTH = 1200;

const STOP_WORDS = new Set([
  "a",
  "about",
  "an",
  "and",
  "are",
  "can",
  "could",
  "for",
  "find",
  "give",
  "hello",
  "hey",
  "hi",
  "i",
  "in",
  "is",
  "it",
  "know",
  "me",
  "of",
  "please",
  "show",
  "tell",
  "the",
  "there",
  "to",
  "what",
  "when",
  "where",
  "which",
  "with",
  "you",
  "your",
  "event",
  "events",
]);

const CATEGORY_ALIASES = {
  tech: "technology",
  technological: "technology",
  sport: "sports",
  culture: "cultural",
  businesses: "business",
};

class ChatbotServiceError extends Error {
  constructor(
    message,
    {
      statusCode = 502,
      code = "PROVIDER_ERROR",
      providerStatus = null,
      model = null,
    } = {}
  ) {
    super(message);
    this.name = "ChatbotServiceError";
    this.statusCode = statusCode;
    this.code = code;
    this.providerStatus = providerStatus;
    this.model = model;
  }
}

function getTimeParts(value) {
  const match = String(value || "")
    .trim()
    .match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);

  if (!match) {
    return null;
  }

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3]?.toUpperCase();

  if (minute > 59 || hour > (meridiem ? 12 : 23) || (meridiem && hour === 0)) {
    return null;
  }

  if (meridiem === "PM" && hour !== 12) {
    hour += 12;
  } else if (meridiem === "AM" && hour === 12) {
    hour = 0;
  }

  return { hour, minute };
}

function getZonedParts(timestamp, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)])
  );

  return values;
}

function convertZonedDateTimeToUtc(year, month, day, hour, minute, timeZone) {
  const desiredWallTime = Date.UTC(year, month - 1, day, hour, minute);
  let timestamp = desiredWallTime;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const zonedParts = getZonedParts(timestamp, timeZone);
    const representedWallTime = Date.UTC(
      zonedParts.year,
      zonedParts.month - 1,
      zonedParts.day,
      zonedParts.hour,
      zonedParts.minute
    );
    timestamp += desiredWallTime - representedWallTime;
  }

  const result = new Date(timestamp);
  return Number.isNaN(result.getTime()) ? null : result;
}

function parseEventStart(event, timeZone) {
  const dateValue = event.date || event.eventDate;
  const dateText = String(dateValue || "").trim();

  if (!dateText) {
    return null;
  }

  const timeParts = getTimeParts(event.time || event.eventTime);
  const dateMatch = dateText.match(/^(\d{4})-(\d{2})-(\d{2})$/);

  if (dateMatch) {
    const [, year, month, day] = dateMatch.map(Number);
    const start = convertZonedDateTimeToUtc(
      year,
      month,
      day,
      timeParts?.hour || 0,
      timeParts?.minute || 0,
      timeZone
    );

    return start;
  }

  const parsedDate = new Date(dateText);

  if (Number.isNaN(parsedDate.getTime())) {
    return null;
  }

  if (!timeParts) {
    return parsedDate;
  }

  const zonedDate = getZonedParts(parsedDate.getTime(), timeZone);
  return convertZonedDateTimeToUtc(
    zonedDate.year,
    zonedDate.month,
    zonedDate.day,
    timeParts.hour,
    timeParts.minute,
    timeZone
  );
}

function formatCountdown(milliseconds) {
  const totalMinutes = Math.max(0, Math.floor(milliseconds / 60000));

  if (totalMinutes < 1) {
    return "Starting now";
  }

  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  const parts = [];

  if (days) {
    parts.push(`${days} day${days === 1 ? "" : "s"}`);
  }
  if (hours) {
    parts.push(`${hours} hour${hours === 1 ? "" : "s"}`);
  }
  if (!days && minutes) {
    parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
  }

  return `In ${parts.join(", ")}`;
}

function normalizeStatus(value) {
  const status = String(value || "").trim().toLowerCase();

  if (status === "ongoing") {
    return "Ongoing";
  }
  if (status === "completed" || status === "ended") {
    return "Completed";
  }
  if (status === "upcoming") {
    return "Upcoming";
  }

  return "";
}

function normalizeEvent(event, now, timeZone) {
  const start = parseEventStart(event, timeZone);
  const recordedStatus = normalizeStatus(event.status);
  let status = recordedStatus || "Upcoming";

  if (
    (!recordedStatus || recordedStatus === "Upcoming") &&
    start &&
    start.getTime() <= now.getTime()
  ) {
    status = "Completed";
  }

  const description = String(
    event.description || event.eventDescription || ""
  ).slice(0, MAX_DESCRIPTION_LENGTH);

  return {
    _id: String(event._id || event.id || ""),
    name: String(event.name || event.eventName || "Untitled event"),
    category: String(
      event.category || event.eventCategory || event.eventType || ""
    ),
    date: String(event.date || event.eventDate || ""),
    time: String(event.time || event.eventTime || ""),
    venue: String(event.venue || event.location || event.eventLocation || ""),
    location: String(event.location || event.eventLocation || event.venue || ""),
    description,
    status,
    startsAt: start ? start.toISOString() : null,
    countdown:
      status === "Upcoming" && start && start.getTime() > now.getTime()
        ? formatCountdown(start.getTime() - now.getTime())
        : "",
  };
}

function getCategoryTerms(message) {
  const categories = [
    "technology",
    "sports",
    "education",
    "cultural",
    "business",
    "music",
    "workshop",
    "entertainment",
  ];
  const terms = new Set();
  const normalizedMessage = message.toLowerCase();

  for (const category of categories) {
    if (normalizedMessage.includes(category)) {
      terms.add(category);
    }
  }

  for (const [alias, category] of Object.entries(CATEGORY_ALIASES)) {
    if (new RegExp(`\\b${alias}\\b`, "i").test(message)) {
      terms.add(category);
    }
  }

  return terms;
}

function scoreEvent(event, message) {
  const normalizedMessage = message.toLowerCase();
  const name = event.name.toLowerCase();
  const category = event.category.toLowerCase();
  const searchableFields = [
    { value: name, weight: 5 },
    { value: category, weight: 5 },
    { value: event.date.toLowerCase(), weight: 3 },
    { value: event.time.toLowerCase(), weight: 3 },
    { value: event.venue.toLowerCase(), weight: 2 },
    { value: event.location.toLowerCase(), weight: 2 },
    { value: event.description.toLowerCase(), weight: 1 },
  ];
  const tokens = normalizedMessage.match(/[a-z0-9]+/g) || [];
  let score = normalizedMessage.includes(name) && name.length > 2 ? 12 : 0;

  for (const token of tokens) {
    const canonicalToken = CATEGORY_ALIASES[token] || token;

    if (STOP_WORDS.has(token)) {
      continue;
    }

    for (const field of searchableFields) {
      if (field.value.includes(canonicalToken)) {
        score += field.weight;
      }
    }

    if (event.status.toLowerCase() === canonicalToken) {
      score += 4;
    }
  }

  const requestedCategories = getCategoryTerms(normalizedMessage);
  if (
    requestedCategories.size &&
    requestedCategories.has(category.toLowerCase())
  ) {
    score += 10;
  }

  const requestedStatus = ["upcoming", "ongoing", "completed"].find((status) =>
    normalizedMessage.includes(status)
  );
  if (requestedStatus && event.status.toLowerCase() === requestedStatus) {
    score += 5;
  }

  return score;
}

function getLocalDate(timestamp, timeZone) {
  const parts = getZonedParts(timestamp, timeZone);
  return [
    String(parts.year).padStart(4, "0"),
    String(parts.month).padStart(2, "0"),
    String(parts.day).padStart(2, "0"),
  ].join("-");
}

function shiftDate(dateValue, days) {
  const [year, month, day] = dateValue.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));

  return [
    String(shifted.getUTCFullYear()).padStart(4, "0"),
    String(shifted.getUTCMonth() + 1).padStart(2, "0"),
    String(shifted.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function getRequestedDateRange(message, now, timeZone) {
  const normalizedMessage = message.toLowerCase();
  const today = getLocalDate(now.getTime(), timeZone);

  if (/\btoday\b/.test(normalizedMessage)) {
    return { start: today, end: today };
  }
  if (/\btomorrow\b/.test(normalizedMessage)) {
    const tomorrow = shiftDate(today, 1);
    return { start: tomorrow, end: tomorrow };
  }
  if (/\bnext week\b/.test(normalizedMessage)) {
    const dayOfWeek = new Date(`${today}T00:00:00Z`).getUTCDay();
    const daysUntilNextMonday = ((8 - dayOfWeek) % 7) || 7;
    const start = shiftDate(today, daysUntilNextMonday);

    return { start, end: shiftDate(start, 6) };
  }
  if (/\bthis week\b/.test(normalizedMessage)) {
    const dayOfWeek = new Date(`${today}T00:00:00Z`).getUTCDay();
    const daysSinceMonday = (dayOfWeek + 6) % 7;

    return { start: shiftDate(today, -daysSinceMonday), end: shiftDate(today, 6 - daysSinceMonday) };
  }
  if (/\bthis month\b/.test(normalizedMessage)) {
    const [year, month] = today.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

    return {
      start: `${year}-${String(month).padStart(2, "0")}-01`,
      end: `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
    };
  }

  return null;
}

function selectRelevantEvents(events, message, now = new Date(), timeZone = "UTC") {
  const normalizedMessage = message.toLowerCase();
  const listAll = /\b(all|every|list|listed|happening|available)\b/.test(
    normalizedMessage
  );
  const requestedCategories = getCategoryTerms(normalizedMessage);
  const requestedStatus = ["upcoming", "ongoing", "completed"].find((status) =>
    normalizedMessage.includes(status)
  );
  const scored = events
    .map((event) => ({ event, score: scoreEvent(event, normalizedMessage) }))
    .filter(({ event }) => {
      const categoryMatches =
        !requestedCategories.size ||
        requestedCategories.has(event.category.toLowerCase());
      const statusMatches =
        !requestedStatus || event.status.toLowerCase() === requestedStatus;

      return categoryMatches && statusMatches;
    })
    .sort((left, right) => right.score - left.score);
  const requestedDateRange = getRequestedDateRange(
    normalizedMessage,
    now,
    timeZone
  );

  if (requestedDateRange) {
    return scored
      .filter(({ event }) => {
        const eventDate = event.startsAt
          ? getLocalDate(new Date(event.startsAt).getTime(), timeZone)
          : event.date.slice(0, 10);

        return (
          eventDate >= requestedDateRange.start &&
          eventDate <= requestedDateRange.end
        );
      })
      .map(({ event }) => event);
  }

  const matches = scored.filter(({ score }) => score > 0);

  if (matches.length) {
    return matches.map(({ event }) => event);
  }

  if (listAll || requestedCategories.size || requestedStatus) {
    return scored.map(({ event }) => event);
  }

  return [];
}

function createChatbotService({
  eventModel = EventModel,
  fetchImpl = globalThis.fetch,
  apiKey,
  model,
  now = () => new Date(),
} = {}) {
  return {
    async ask({ message, history = [], timeZone = "UTC" }) {
      const configuredApiKey =
        apiKey === undefined ? process.env.GEMINI_API_KEY : apiKey;
      const configuredModel =
        model === undefined
          ? process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"
          : model;
      const normalizedApiKey =
        typeof configuredApiKey === "string" ? configuredApiKey.trim() : "";
      const normalizedModel =
        typeof configuredModel === "string" && configuredModel.trim()
          ? configuredModel.trim()
          : "gemini-3.5-flash-lite";

      if (!normalizedApiKey) {
        throw new ChatbotServiceError("AI service is not configured.", {
          statusCode: 503,
          code: "MISSING_API_KEY",
        });
      }

      if (typeof fetchImpl !== "function") {
        throw new ChatbotServiceError("AI service is unavailable.", {
          statusCode: 503,
          code: "FETCH_UNAVAILABLE",
        });
      }

      const eventDocuments = await eventModel
        .find({})
        .select(
          "name eventName category eventCategory eventType date eventDate time eventTime venue location eventLocation description eventDescription status"
        )
        .lean();
      const currentTime = now();
      const events = eventDocuments.map((event) =>
        normalizeEvent(event, currentTime, timeZone)
      );
      const recentUserContext = history
        .filter((item) => item.role === "user")
        .slice(-3)
        .map((item) => item.content);
      const searchQuery = [...recentUserContext, message].join(" ");
      const relevantEvents = selectRelevantEvents(
        events,
        searchQuery,
        currentTime,
        timeZone
      );
      const contextEvents = relevantEvents.slice(0, MAX_EVENTS_IN_CONTEXT);
      const publicEvents = contextEvents.slice(0, MAX_EVENTS_IN_RESPONSE);
      const systemMessage = [
        "You are Eventora's event assistant for the User Side website.",
        "Answer naturally and concisely using only the supplied event records.",
        "Never invent event names, categories, dates, times, locations, descriptions, statuses, or countdowns.",
        "If no supplied event matches, say so and ask the user to try another event name or category.",
        "Use each event's supplied status and countdown. Interpret event dates and times in the user's supplied time zone.",
        `Current time: ${currentTime.toISOString()}. User time zone: ${timeZone}.`,
        `Event records: ${JSON.stringify(contextEvents)}`,
      ].join("\n");
      let providerResponse;

      try {
        providerResponse = await fetchImpl(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            normalizedModel
          )}:generateContent`,
          {
            method: "POST",
            headers: {
              "x-goog-api-key": normalizedApiKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              systemInstruction: {
                parts: [{ text: systemMessage }],
              },
              contents: [
                ...history.map((item) => ({
                  role: item.role === "assistant" ? "model" : "user",
                  parts: [{ text: item.content }],
                })),
                { role: "user", parts: [{ text: message }] },
              ],
              generationConfig: {
                maxOutputTokens: 700,
              },
            }),
            signal: AbortSignal.timeout(20000),
          }
        );
      } catch (error) {
        const timedOut =
          error?.name === "TimeoutError" || error?.name === "AbortError";
        throw new ChatbotServiceError("AI provider could not be reached.", {
          statusCode: timedOut ? 504 : 502,
          code: timedOut ? "GEMINI_TIMEOUT" : "GEMINI_UNREACHABLE",
        });
      }
      let responseBody;

      try {
        responseBody = await providerResponse.json();
      } catch {
        throw new ChatbotServiceError("AI provider returned an invalid response.", {
          statusCode: 502,
          code: "INVALID_PROVIDER_RESPONSE",
        });
      }

      if (!providerResponse.ok) {
        const providerMessage =
          typeof responseBody?.error?.message === "string"
            ? responseBody.error.message
            : "";
        const invalidApiKey =
          /api[\s_-]*key.*(invalid|not valid)|(invalid|not valid).*api[\s_-]*key/i.test(
            providerMessage
          );
        let code = "GEMINI_REQUEST_FAILED";
        let statusCode = 502;

        if (invalidApiKey) {
          code = "GEMINI_INVALID_API_KEY";
          statusCode = 503;
        } else if (
          providerResponse.status === 401 ||
          providerResponse.status === 403
        ) {
          code = "GEMINI_ACCESS_DENIED";
          statusCode = 503;
        } else if (providerResponse.status === 429) {
          code = "GEMINI_QUOTA_EXCEEDED";
          statusCode = 503;
        } else if (providerResponse.status >= 500) {
          code = "GEMINI_UNAVAILABLE";
          statusCode = 503;
        }

        throw new ChatbotServiceError("AI provider request failed.", {
          statusCode,
          code,
          providerStatus: providerResponse.status,
          model: normalizedModel,
        });
      }

      const answer = responseBody?.candidates?.[0]?.content?.parts
        ?.map((part) => part.text)
        .filter((text) => typeof text === "string")
        .join("");
      if (typeof answer !== "string" || !answer.trim()) {
        throw new ChatbotServiceError("AI provider returned an empty response.", {
          statusCode: 502,
          code: "EMPTY_PROVIDER_RESPONSE",
        });
      }

      return {
        answer: answer.trim(),
        events: publicEvents,
      };
    },
  };
}

module.exports = {
  ChatbotServiceError,
  createChatbotService,
  normalizeEvent,
  parseEventStart,
  selectRelevantEvents,
};
