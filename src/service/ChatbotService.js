const EventModel = require("../model/EventModel");
const BookTicketModel = require("../model/BookTicketModel");
const {
  appendClosingGreeting,
  dedupeEquivalentEvents,
  getCancellationPhase,
  getCategoryTerms,
  getEventCollectionIntent,
  getEventBookingPolicyResponse,
  getRequestedDateRange,
  rankEventNameMatches,
  resolveChatbotResponse,
  resolveTicketAvailabilityQuestion,
  selectEventList,
} = require("./ChatbotKnowledge");
const { filterActiveEvents } = require("../utils/eventExpiration");

const MAX_DESCRIPTION_LENGTH = 1200;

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

function getLocalDate(timestamp, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );

  return `${values.year}-${values.month}-${values.day}`;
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
  const startDate = start ? getLocalDate(start.getTime(), timeZone) : "";
  const currentDate = getLocalDate(now.getTime(), timeZone);
  const hasElapsed = start && startDate < currentDate;

  if (
    (!recordedStatus || recordedStatus === "Upcoming") &&
    hasElapsed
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
    organizer: String(event.organizer || event.organizerName || ""),
    ticketPrice:
      event.ticketPrice !== undefined
        ? event.ticketPrice
        : event.tickets !== undefined
          ? event.tickets
          : "",
    tickets: event.tickets,
    description,
    status,
    startsAt: start ? start.toISOString() : null,
    countdown:
      status === "Upcoming" && start && start.getTime() > now.getTime()
        ? formatCountdown(start.getTime() - now.getTime())
        : "",
  };
}

function selectRelevantEvents(events, message, now = new Date(), timeZone = "UTC") {
  return selectEventList(events, message, now, timeZone) || [];
}

async function getConfirmedBookedTicketCounts(bookingModel, eventIds) {
  if (!eventIds.length) {
    return new Map();
  }

  const rows = await bookingModel.aggregate([
    {
      $match: {
        eventId: { $in: eventIds },
        status: "Confirmed",
        numberOfTickets: { $type: "number", $gt: 0 },
      },
    },
    {
      $group: {
        _id: {
          eventId: "$eventId",
          bookingKey: {
            $cond: [
              {
                $and: [
                  { $ne: [{ $ifNull: ["$idempotencyKey", null] }, null] },
                  { $ne: ["$idempotencyKey", ""] },
                ],
              },
              { userId: "$userId", idempotencyKey: "$idempotencyKey" },
              { bookingId: "$_id" },
            ],
          },
        },
        numberOfTickets: { $max: "$numberOfTickets" },
      },
    },
    {
      $group: {
        _id: "$_id.eventId",
        confirmedBookedTickets: { $sum: "$numberOfTickets" },
      },
    },
  ]);
  return new Map(
    rows.map((row) => [String(row._id), row.confirmedBookedTickets])
  );
}

function createChatbotService({
  eventModel = EventModel,
  bookingModel = BookTicketModel,
  fetchImpl = globalThis.fetch,
  apiKey,
  model,
  now = () => new Date(),
} = {}) {
  return {
    async ask({ message, history = [], timeZone = "UTC", userId }) {
      const policyResponse = getEventBookingPolicyResponse(message, history);
      if (policyResponse) {
        return { answer: policyResponse, events: [] };
      }

      const eventDocuments = await eventModel
        .find({})
        .select(
          "name eventName organizer organizerName category eventCategory eventType date eventDate time eventTime venue location eventLocation description eventDescription ticketPrice tickets status"
        )
        .lean();
      const currentTime = now();
      const cancellationPhase = getCancellationPhase(message, history);
      const normalizedEvents = eventDocuments
        .filter((event) => {
          const status = String(event.status || "").trim().toLowerCase();
          return (
            !status ||
            ["upcoming", "ongoing", "completed", "complete", "ended"].includes(
              status
            )
          );
        })
        .map((event) => normalizeEvent(event, currentTime, timeZone));
      const events = cancellationPhase
        ? normalizedEvents
        : filterActiveEvents(normalizedEvents, currentTime);

      let collectionIntent = getEventCollectionIntent(message);
      if (
        collectionIntent &&
        rankEventNameMatches(normalizedEvents, message).some(
          ({ score }) => score === 1000
        )
      ) {
        collectionIntent = "";
      }

      if (collectionIntent) {
        const collectionEvents = dedupeEquivalentEvents(events);
        const categories = getCategoryTerms(message, events);
        const dateRange = getRequestedDateRange(message, currentTime, timeZone);
        const upcomingOnly =
          collectionIntent === "available-events" &&
          /\bupcoming\b/.test(message.toLowerCase());
        const candidateEvents = collectionEvents.filter((event) => {
          if (upcomingOnly && event.status !== "Upcoming") {
            return false;
          }
          if (
            categories.size &&
            ![...categories].some((category) =>
              event.category.toLowerCase().includes(category)
            )
          ) {
            return false;
          }
          const eventDate = event.date.slice(0, 10);
          return (
            !dateRange ||
            (eventDate >= dateRange.start && eventDate <= dateRange.end)
          );
        });
        if (collectionIntent === "event-categories") {
          const categoryByKey = new Map();
          for (const event of candidateEvents) {
            const category = String(event.category || "").trim();
            if (category && !categoryByKey.has(category.toLocaleLowerCase())) {
              categoryByKey.set(category.toLocaleLowerCase(), category);
            }
          }
          const categories = [...categoryByKey.values()].sort((left, right) =>
            left.localeCompare(right)
          );
          return {
            answer: categories.length
              ? `Available event categories:\n${categories
                  .map((category) => `- ${category}`)
                  .join("\n")}`
              : "There are currently no event categories available.",
            events: [],
          };
        }

        const eventDocumentsById = new Map(
          eventDocuments.map((event) => [String(event._id), event])
        );
        const eligibleEventDocuments = candidateEvents
          .map((event) => eventDocumentsById.get(event._id))
          .filter(
            (event) =>
              event &&
              Number.isInteger(event.tickets) &&
              event.tickets >= 0
          );
        const bookedCounts = await getConfirmedBookedTicketCounts(
          bookingModel,
          eligibleEventDocuments.map((event) => event._id)
        );
        const inventory = candidateEvents
          .map((event) => {
            const eventDocument = eventDocumentsById.get(event._id);
            const totalTickets = Number(eventDocument?.tickets);
            const bookedTickets =
              bookedCounts.get(String(eventDocument?._id)) ?? 0;
            if (
              !Number.isInteger(totalTickets) ||
              totalTickets < 0 ||
              !Number.isInteger(bookedTickets) ||
              bookedTickets < 0
            ) {
              return null;
            }

            return {
              event,
              totalTickets,
              bookedTickets,
              remainingTickets: totalTickets - bookedTickets,
              priceConfigured:
                typeof eventDocument.ticketPrice === "number" &&
                Number.isFinite(eventDocument.ticketPrice) &&
                eventDocument.ticketPrice >= 0,
            };
          })
          .filter((entry) => entry && entry.remainingTickets >= 0);

        inventory.sort((left, right) => {
          if (!left.event.startsAt) return 1;
          if (!right.event.startsAt) return -1;
          return (
            new Date(left.event.startsAt).getTime() -
            new Date(right.event.startsAt).getTime()
          );
        });

        if (collectionIntent === "sold-out-events") {
          const soldOutEvents = inventory.filter(
            (entry) => entry.remainingTickets === 0
          );
          return {
            answer: soldOutEvents.length
              ? `Sold-out events:\n${soldOutEvents
                  .map(
                    ({ event }) =>
                      `- ${event.name}${event.category ? ` — ${event.category}` : ""}${event.date ? ` — ${event.date}` : ""}`
                  )
                  .join("\n")}`
              : "There are currently no sold-out events.",
            events: soldOutEvents.map(
              ({ event, totalTickets, bookedTickets, remainingTickets }) => ({
                ...event,
                totalTickets,
                bookedTickets,
                remainingTickets,
              })
            ),
          };
        }

        const bookableEvents = inventory.filter(
          (entry) => entry.remainingTickets > 0 && entry.priceConfigured
        );
        return {
          answer: bookableEvents.length
            ? `Available events:\n${bookableEvents
                .map(
                  ({ event, remainingTickets }) =>
                    `- ${event.name}${event.category ? ` | Category: ${event.category}` : ""}${event.date ? ` | Date: ${event.date}` : ""}${event.venue ? ` | Venue: ${event.venue}` : ""} | Tickets available: ${remainingTickets}`
                )
                .join("\n")}`
            : "There are currently no bookable events available.",
          events: bookableEvents.map(
            ({ event, totalTickets, bookedTickets, remainingTickets }) => ({
              ...event,
              totalTickets,
              bookedTickets,
              remainingTickets,
            })
          ),
        };
      }

      const availabilityRequest = resolveTicketAvailabilityQuestion(
        message,
        normalizedEvents
      );
      if (availabilityRequest?.answer) {
        return availabilityRequest;
      }
      if (availabilityRequest?.event) {
        const eventDocument = eventDocuments.find(
          (event) => String(event._id) === availabilityRequest.event._id
        );
        const totalTickets = Number(eventDocument?.tickets);
        if (
          !Number.isInteger(totalTickets) ||
          totalTickets < 0 ||
          !eventDocument?._id
        ) {
          return {
            answer: `Ticket availability for ${availabilityRequest.event.name} is unavailable because its ticket total isn't listed.`,
            events: [],
          };
        }

        const bookedTickets = Number(
          (
            await getConfirmedBookedTicketCounts(bookingModel, [
              eventDocument._id,
            ])
          ).get(String(eventDocument._id)) ?? 0
        );
        if (!Number.isInteger(bookedTickets) || bookedTickets < 0) {
          return {
            answer: `Ticket availability for ${availabilityRequest.event.name} is unavailable because the confirmed booking data is invalid.`,
            events: [],
          };
        }

        const remainingTickets = totalTickets - bookedTickets;
        if (remainingTickets < 0) {
          return {
            answer: `Ticket availability for ${availabilityRequest.event.name} is unavailable because the confirmed bookings exceed its ticket total.`,
            events: [],
          };
        }
        if (remainingTickets === 0) {
          return {
            answer: `Yes, ${availabilityRequest.event.name} is SOLD OUT. All tickets have been booked.`,
            events: [availabilityRequest.event],
          };
        }

        return {
          answer: `${availabilityRequest.event.name} currently has ${remainingTickets} ticket${remainingTickets === 1 ? "" : "s"} available. A total of ${bookedTickets} ticket${bookedTickets === 1 ? "" : "s"} have been booked out of ${totalTickets} tickets.`,
          events: [availabilityRequest.event],
        };
      }

      let bookings = [];
      if (
        userId &&
        (cancellationPhase === "event" ||
          cancellationPhase === "confirmation")
      ) {
        bookings = await bookingModel
          .find({ userId })
          .select(
            "_id userId eventId eventName eventDate eventTime status bookingDate numberOfTickets"
          )
          .lean();
      }
      const resolved = resolveChatbotResponse({
        message,
        history,
        events,
        bookings,
        now: currentTime,
        timeZone,
      });

      if (!resolved.useModel) {
        return resolved;
      }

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

      const systemMessage = [
        "You are Eventora's event assistant for the User Side website.",
        "Answer the user's exact question calmly, clearly, and in the language they used when possible.",
        "Use only facts in the verified event record below. Never infer eligibility, activities, facilities, price, or other details that are not recorded.",
        "If the event record does not contain the information needed to answer an event-related question, reply exactly: \"For more information about this event, please visit the Events page on Eventora.\" Do not invent details or mention unrelated events.",
        "Keep the answer concise unless the user asks for complete details. Do not add a greeting, sign-off, or repeat conversation history. The backend adds a closing greeting only when the user clearly signals the conversation is ending and the answer does not ask a question.",
        `Current time: ${currentTime.toISOString()}. User time zone: ${timeZone}.`,
        `Verified event record: ${JSON.stringify(resolved.event)}`,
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
              contents: [{ role: "user", parts: [{ text: message }] }],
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
        answer: appendClosingGreeting(answer.trim(), { history, message }),
        events: resolved.events,
      };
    },
  };
}

module.exports = {
  ChatbotServiceError,
  createChatbotService,
  getTimeParts,
  normalizeEvent,
  parseEventStart,
  selectRelevantEvents,
};
