const CATEGORY_ALIASES = new Map([
  ["tech", "technology"],
  ["technological", "technology"],
  ["sport", "sports"],
  ["culture", "cultural"],
  ["businesses", "business"],
  ["workshops", "workshop"],
]);

const KNOWN_CATEGORIES = [
  "technology",
  "sports",
  "education",
  "cultural",
  "business",
  "music",
  "workshop",
  "conference",
  "entertainment",
];

const TAMIL_CATEGORY_ALIASES = new Map([
  ["தொழில்நுட்ப", "technology"],
  ["தொழில்நுட்பம்", "technology"],
  ["விளையாட்டு", "sports"],
  ["கலாச்சாரம்", "cultural"],
  ["இசை", "music"],
  ["பட்டறை", "workshop"],
  ["கல்வி", "education"],
]);

const STOP_WORDS = new Set([
  "a",
  "about",
  "an",
  "all",
  "and",
  "any",
  "are",
  "can",
  "could",
  "every",
  "event",
  "events",
  "find",
  "for",
  "give",
  "hello",
  "help",
  "hey",
  "hi",
  "how",
  "i",
  "in",
  "is",
  "it",
  "know",
  "me",
  "of",
  "please",
  "recommend",
  "suggest",
  "show",
  "tell",
  "the",
  "there",
  "to",
  "date",
  "time",
  "day",
  "days",
  "left",
  "start",
  "starts",
  "venue",
  "location",
  "category",
  "status",
  "many",
  "at",
  "what",
  "when",
  "where",
  "which",
  "with",
  "you",
  "your",
  "upcoming",
  "ongoing",
  "completed",
  "happening",
  "available",
  "this",
  "next",
  "week",
  "month",
  "today",
  "tomorrow",
  "does",
  "will",
  "happen",
  "happens",
  "happening",
  "take",
  "place",
  "begin",
  "begins",
  "start",
  "starts",
  "starting",
  "soon",
  "much",
  "remaining",
  "left",
  "soonest",
  "first",
  "earliest",
  "early",
  "earlier",
  "compare",
  "comparison",
  "versus",
  "vs",
  "difference",
  "purpose",
  "activities",
  "activity",
  "special",
  "suitable",
  "students",
  "student",
  "participate",
  "participation",
  "attending",
  "attend",
  "before",
  "explain",
  "everything",
  "complete",
  "full",
  "details",
  "information",
  "another",
  "other",
  "long",
  "one",
  "its",
  "that",
  "it",
  "நிகழ்ச்சி",
  "நிகழ்ச்சிகள்",
  "காட்டு",
  "எல்லா",
  "என்ன",
]);

const CLOSING_GREETINGS = [
  "Have a wonderful day!",
  "Happy exploring with Eventora!",
  "Thank you for choosing Eventora!",
  "Enjoy your event!",
  "We're happy to help. Have a great day!",
];
const TAMIL_CLOSING_GREETINGS = [
  "இனிய நாளாக அமையட்டும்!",
  "Eventora-வுடன் மகிழ்ச்சியாக நிகழ்ச்சிகளைத் தேடுங்கள்!",
  "Eventora-வைத் தேர்ந்தெடுத்ததற்கு நன்றி!",
  "நிகழ்ச்சியை மகிழ்ச்சியாக அனுபவியுங்கள்!",
];
const CANCELLATION_EVENT_PROMPT =
  "Sure! Could you please tell me which event you want to cancel?";
const CANCELLATION_CONFIRMATION_PROMPT =
  "Would you like me to proceed with cancelling your booking?";
const CANCELLATION_CHOICE_PROMPT =
  "Which event booking would you like to cancel?";
const EVENT_INFO_FALLBACK =
  "For more information about this event, please visit the Events page on Eventora.";
const SUPPORT_CONTACT_ANSWER =
  "You can find our support team contact details on the Contact page. Please visit the Contact section on Eventora.";

function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/([a-z])[\u0300-\u036f]+/g, "$1")
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}

function getEventBookingPolicyResponse(message, history = []) {
  const normalized = normalizeText(message);
  const lastAssistantMessage = [...history]
    .reverse()
    .find((item) => item.role === "assistant");
  const previousCancellationPrompt =
    lastAssistantMessage?.content &&
    [
      CANCELLATION_EVENT_PROMPT,
      CANCELLATION_CONFIRMATION_PROMPT,
      CANCELLATION_CHOICE_PROMPT,
    ].some((prompt) => lastAssistantMessage.content.includes(prompt));

  if (/\b(refund|refunded|refunds|money back)\b/.test(normalized)) {
    return "No refund is available for confirmed event bookings.";
  }

  if (
    /\b(cancel|cancellation|cancelled|cancelling)\b/.test(normalized) ||
    previousCancellationPrompt
  ) {
    return "Event booking cancellation is not available. This was communicated during the booking confirmation process. Once a booking is confirmed, it cannot be cancelled.";
  }

  return null;
}

function resolveTicketAvailabilityQuestion(message, events = []) {
  const normalized = normalizeText(message);
  const availabilityQuestion =
    /\b(sold out|fully booked|fully sold out)\b/.test(normalized) ||
    (/\b(tickets?|seats?)\b/.test(normalized) &&
      /\b(available|availability|remaining|left|how many|count|number)\b/.test(
        normalized
      ));

  if (!availabilityQuestion) {
    return null;
  }

  if (!Array.isArray(events) || events.length === 0) {
    return {
      answer:
        "Event data is currently unavailable, so I can't verify ticket availability.",
      events: [],
    };
  }

  const matches = rankEventNameMatches(events, message);
  if (!matches.length) {
    return {
      answer:
        "Please provide the exact event name so I can check its ticket availability.",
      events: [],
    };
  }

  if (matches.length > 1 && matches[0].score === matches[1].score) {
    return {
      answer:
        "I found more than one matching event. Please provide the exact event name and date.",
      events: [],
    };
  }

  return { event: matches[0].event };
}

function getEventCollectionIntent(message) {
  const normalized = normalizeText(message);
  const mentionsEvents = /\b(events?|concerts?|workshops?)\b/.test(normalized);
  const mentionsEventCollection = /\b(events|concerts|workshops)\b/.test(
    normalized
  );

  if (
    mentionsEventCollection &&
    /\b(sold out|fully booked|no tickets left)\b/.test(normalized)
  ) {
    return "sold-out-events";
  }
  if (
    /\b(categories|category options|event types|types of events)\b/.test(
      normalized
    )
  ) {
    return "event-categories";
  }
  if (
    mentionsEvents &&
    (/\b(available|upcoming|bookable)\b/.test(normalized) ||
      (/\b(can|could) i book\b/.test(normalized) &&
        /\bevents\b/.test(normalized)))
  ) {
    return "available-events";
  }

  return "";
}

function isContactSupportQuestion(message) {
  return /\b(support|contact|contact us|team|customer service|phone number|contact number|email address|call)\b/.test(
    normalizeText(message)
  );
}

function isEventRelatedQuestion(message) {
  return /\b(events?|concerts?|workshops?|tickets?|venue|sold out|availability|attend|facilities|activities|participants?|parking|accessible|access|kids|children|allow|offer|include|provide|features?|eventora event)\b/.test(
    normalizeText(message)
  );
}

function normalizeEventName(value) {
  return normalizeText(String(value || "").trim().toLowerCase());
}

function getTokens(value) {
  return normalizeText(value)
    .split(/\s+/)
    .filter((token) => token && !STOP_WORDS.has(token));
}

function normalizeQueryToken(token) {
  const alias = CATEGORY_ALIASES.get(token) || token;
  const tamilAlias = [...TAMIL_CATEGORY_ALIASES].find(
    ([value]) => normalizeText(value) === alias
  );
  return tamilAlias ? tamilAlias[1] : TAMIL_CATEGORY_ALIASES.get(alias) || alias;
}

function getCategoryTerms(message, events) {
  const normalizedMessage = normalizeText(message);
  const queryTokens = getTokens(message).map(normalizeQueryToken);
  const categories = new Set(KNOWN_CATEGORIES);

  for (const event of events) {
    if (event.category) {
      categories.add(normalizeText(event.category));
    }
  }

  const requested = new Set();
  for (const category of categories) {
    const normalizedCategory = normalizeCategory(category);
    if (
      normalizedCategory &&
      (normalizedMessage.includes(normalizedCategory) ||
        queryTokens.some(
          (token) =>
            normalizeCategory(token) === normalizedCategory ||
            areOneTypoApart(token, normalizedCategory)
        ))
    ) {
      requested.add(normalizedCategory);
    }
  }

  for (const [alias, category] of CATEGORY_ALIASES) {
    if (
      new RegExp(`(^|\\s)${alias}(\\s|$)`, "i").test(normalizedMessage) ||
      queryTokens.some((token) => areOneTypoApart(token, alias))
    ) {
      requested.add(category);
    }
  }

  for (const [alias, category] of TAMIL_CATEGORY_ALIASES) {
    if (message.includes(alias)) {
      requested.add(category);
    }
  }

  return requested;
}

function normalizeCategory(value) {
  const category = normalizeText(value);
  const alias = CATEGORY_ALIASES.get(category) || category;
  return TAMIL_CATEGORY_ALIASES.get(alias) || alias;
}

function getRequestedStatus(message) {
  const normalizedMessage = normalizeText(message);
  const status = ["upcoming", "ongoing", "completed"].find((status) =>
    normalizedMessage.includes(status)
  );
  if (status) return status;
  if (/வரவிருக்கும்/.test(message)) return "upcoming";
  if (/நடந்து/.test(message)) return "ongoing";
  if (/முடிந்த/.test(message)) return "completed";
  return "";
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
  const normalizedMessage = normalizeText(message);
  const today = getLocalDate(now.getTime(), timeZone);

  if (/\btoday\b|இன்று/.test(normalizedMessage)) {
    return { start: today, end: today };
  }
  if (/\btomorrow\b|நாளை/.test(normalizedMessage)) {
    const tomorrow = shiftDate(today, 1);
    return { start: tomorrow, end: tomorrow };
  }
  if (/\bnext week\b|அடுத்த வாரம்/.test(normalizedMessage)) {
    const dayOfWeek = new Date(`${today}T00:00:00Z`).getUTCDay();
    const daysUntilNextMonday = ((8 - dayOfWeek) % 7) || 7;
    const start = shiftDate(today, daysUntilNextMonday);
    return { start, end: shiftDate(start, 6) };
  }
  if (/\bthis week\b|இந்த வாரம்/.test(normalizedMessage)) {
    const dayOfWeek = new Date(`${today}T00:00:00Z`).getUTCDay();
    const daysSinceMonday = (dayOfWeek + 6) % 7;
    const start = shiftDate(today, -daysSinceMonday);
    return { start, end: shiftDate(start, 6) };
  }
  if (/\bthis month\b|இந்த மாதம்/.test(normalizedMessage)) {
    const [year, month] = today.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      start: `${year}-${String(month).padStart(2, "0")}-01`,
      end: `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
    };
  }

  return null;
}

function scoreEventName(event, message) {
  const normalizedName = normalizeEventName(event.name);
  const normalizedMessage = normalizeEventName(message);

  if (!normalizedName) {
    return 0;
  }
  if (normalizedMessage.includes(normalizedName)) {
    return 1000;
  }

  const nameTokens = getTokens(normalizedName).map(
    (token) => CATEGORY_ALIASES.get(token) || token
  );
  const queryTokens = getTokens(message).map(
    (token) => CATEGORY_ALIASES.get(token) || token
  );
  const matchingTokens = nameTokens.filter((nameToken) =>
    queryTokens.some(
      (queryToken) =>
        queryToken === nameToken || areOneTypoApart(queryToken, nameToken)
    )
  );
  if (!matchingTokens.length) {
    return 0;
  }

  const nameCoverage = matchingTokens.length / nameTokens.length;
  if (nameCoverage < 0.5) {
    return 0;
  }
  const queryCoverage = matchingTokens.length / Math.max(queryTokens.length, 1);
  const score = nameCoverage * 80 + queryCoverage * 20;
  return score;
}

function getEventIdentity(event) {
  return JSON.stringify([
    normalizeEventName(event.name),
    String(event.category || "").trim().toLowerCase(),
    String(event.date || "").trim(),
    String(event.time || "").trim().toLowerCase(),
    String(event.venue || "").trim().toLowerCase(),
    String(event.location || "").trim().toLowerCase(),
    String(event.description || "").trim().toLowerCase(),
    String(event.status || "").trim().toLowerCase(),
  ]);
}

function dedupeEquivalentEvents(events) {
  const unique = new Map();
  for (const event of events) {
    const identity = getEventIdentity(event);
    if (!unique.has(identity)) {
      unique.set(identity, event);
    }
  }
  return [...unique.values()];
}

function areOneTypoApart(left, right) {
  const leftIsTamil = /[\u0B80-\u0BFF]/.test(left);
  const rightIsTamil = /[\u0B80-\u0BFF]/.test(right);
  if (
    leftIsTamil !== rightIsTamil ||
    left.length < 5 ||
    right.length < 5 ||
    Math.abs(left.length - right.length) > 1
  ) {
    return false;
  }

  let leftIndex = 0;
  let rightIndex = 0;
  let edits = 0;

  while (leftIndex < left.length && rightIndex < right.length) {
    if (left[leftIndex] === right[rightIndex]) {
      leftIndex += 1;
      rightIndex += 1;
      continue;
    }

    edits += 1;
    if (edits > 1) {
      return false;
    }
    if (
      leftIndex + 1 < left.length &&
      rightIndex + 1 < right.length &&
      left[leftIndex] === right[rightIndex + 1] &&
      left[leftIndex + 1] === right[rightIndex]
    ) {
      leftIndex += 2;
      rightIndex += 2;
    } else if (left.length > right.length) {
      leftIndex += 1;
    } else if (right.length > left.length) {
      rightIndex += 1;
    } else {
      leftIndex += 1;
      rightIndex += 1;
    }
  }

  return edits + (left.length - leftIndex) + (right.length - rightIndex) <= 1;
}

function rankEventNameMatches(events, message) {
  return dedupeEquivalentEvents(events)
    .map((event) => ({ event, score: scoreEventName(event, message) }))
    .filter(({ score }) => score >= 40)
    .sort((left, right) => right.score - left.score);
}

function isListRequest(message, categoryTerms, dateRange) {
  const normalizedMessage = normalizeText(message);
  const listLanguage =
    /\b(all|every|list|show|recommend|suggest|available|any|upcoming|ongoing|completed)\b/.test(
      normalizedMessage
    ) ||
    /\bwhat events\b|\bwhich events\b/.test(normalizedMessage) ||
    /காட்டு|பட்டியல்|ஏதேனும்|உள்ளதா|என்ன.*நிகழ்ச்சி/.test(message);

  return (
    /\bevents\b/.test(normalizedMessage) ||
    (categoryTerms.size > 0 && listLanguage) ||
    Boolean(dateRange && listLanguage) ||
    /\brecommend\b|\bsuggest\b/.test(normalizedMessage)
  );
}

function selectEventList(events, message, now, timeZone) {
  const categoryTerms = getCategoryTerms(message, events);
  const requestedStatus = getRequestedStatus(message);
  const requestedDateRange = getRequestedDateRange(message, now, timeZone);
  const normalizedMessage = normalizeText(message);
  const broadList =
    /\b(all|every|upcoming|available)\s+events\b/.test(normalizedMessage) ||
    /\b(events|workshops)\s+(are\s+)?(available|happening)\b/.test(
      normalizedMessage
    ) ||
    /எல்லா.*நிகழ்ச்சி/.test(message);
  const includeCompleted =
    /\b(all|every)\s+events\b/.test(normalizedMessage) ||
    /எல்லா.*நிகழ்ச்சி/.test(message);
  const recommendation =
    /\brecommend\b|\bsuggest\b|பரிந்துரை/.test(normalizedMessage);
  const listRequest = isListRequest(
    message,
    categoryTerms,
    requestedDateRange
  );

  if (!listRequest) {
    return null;
  }

  const queryTokens = getTokens(message).map(normalizeQueryToken);
  const categoryTokens = new Set(
    [...categoryTerms].flatMap((category) => normalizeText(category).split(/\s+/))
  );
  const contentTokens = queryTokens.filter(
    (token) =>
      !categoryTokens.has(token) &&
      ![...categoryTerms].some((category) =>
        areOneTypoApart(token, normalizeText(category))
      )
  );
  const matched = dedupeEquivalentEvents(events.filter((event) => {
    if (recommendation && event.status !== "Upcoming") {
      return false;
    }
    if (
      categoryTerms.size &&
      ![...categoryTerms].some((category) =>
        normalizeCategory(event.category).includes(category)
      )
    ) {
      return false;
    }
    if (requestedStatus && event.status.toLowerCase() !== requestedStatus) {
      return false;
    }
    if (
      !requestedStatus &&
      !includeCompleted &&
      event.status === "Completed"
    ) {
      return false;
    }

    const eventDate = event.startsAt
      ? getLocalDate(new Date(event.startsAt).getTime(), timeZone)
      : event.date.slice(0, 10);
    if (
      requestedDateRange &&
      (!eventDate ||
        eventDate < requestedDateRange.start ||
        eventDate > requestedDateRange.end)
    ) {
      return false;
    }

    const searchableTokens = new Set(
      getTokens(
        `${normalizeEventName(event.name)} ${event.category} ${event.venue} ${event.location} ${event.description}`
      ).map((token) => CATEGORY_ALIASES.get(token) || token)
    );
    if (contentTokens.length) {
      return contentTokens.every((token) => searchableTokens.has(token));
    }

    return (
      broadList ||
      categoryTerms.size > 0 ||
      Boolean(requestedStatus) ||
      Boolean(requestedDateRange) ||
      recommendation
    );
  }));

  const sorted = matched.sort((left, right) => {
    if (!left.startsAt) return 1;
    if (!right.startsAt) return -1;
    return new Date(left.startsAt) - new Date(right.startsAt);
  });
  return recommendation ? sorted.slice(0, 3) : sorted;
}

function getEventIntent(message) {
  const normalized = normalizeText(message);
  if (
    /\bcompare\b|\bcomparison\b|\bversus\b|\bvs\b|\bdifference between\b/.test(
      normalized
    )
  ) {
    return "comparison";
  }
  if (
    /\bwhich event\b.*\b(first|earliest|soonest|next)\b|\bwhich one\b.*\b(first|earliest|soonest)\b|\bwhich happens first\b/.test(
      normalized
    ) ||
    /\b(?:next|upcoming|nearest|soonest)\s+(?:scheduled\s+)?event\b|\bwhat event happens next\b|\bwhat(?:'s| is)\s+(?:happening|coming)\s+next\b|\bwhich event (?:is )?next\b|அடுத்த\s+நிகழ்ச்சி|அடுத்த\s+நிகழ்வு/.test(
      normalized
    )
  ) {
    return "earliest";
  }
  if (
    /\b(full|complete|all)\s+(details|information)\b|\btell me everything\b/.test(
      normalized
    ) ||
    /முழு விவரம்|முழு தகவல்/.test(normalized)
  ) {
    return "details";
  }
  if (
    /\btomorrow\b|நாளை/.test(normalized)
  ) {
    return "tomorrow";
  }
  if (
    /\btoday\b|இன்று/.test(normalized)
  ) {
    return "today";
  }
  if (
    /\bwhich day\b|\bwhat day of the week\b|\bday of the week\b|\bweekday\b|\bentha kilamai\b|எந்த கிழமை|எந்த நாள்/.test(
      normalized
    )
  ) {
    return "weekday";
  }
  if (
    /\bhow many days\b.*\b(left|until|remaining)\b|\bdays (left|until|remaining)\b|\bhow long (until|before|left|remaining)\b|\bhow much time\b.*\b(left|until|remaining|before)\b|\bhow soon\b|\btime (left|remaining)\b|\bcountdown\b|\b(evlo|ethana|eththanai) naal\b|\bnaal.*irukku\b|நாள்.*மீதம்/.test(
      normalized
    )
  ) {
    return "countdown";
  }
  if (
    /\bwhen\b|\bdate\b|\bwhich day\b|\beppo\b|\bentha date\b|எப்போது|தேதி|நாள்/.test(
      normalized
    )
  ) {
    return "date";
  }
  if (
    /\bwhat time\b|\btime\b|\bstarts? at\b|\bmani\b|\bethana mani\b|மணி|நேரம்/.test(
      normalized
    )
  ) {
    return "time";
  }
  if (
    /\bwhere\b|\bvenue\b|\blocation\b|\bwhere.*happen\b|\benga\b|\bengae\b|எங்கே|இடம்/.test(
      normalized
    )
  ) {
    return "location";
  }
  if (/\bcategory\b|\btype of event\b|\bvagai\b|வகை/.test(normalized)) {
    return "category";
  }
  if (  /\bstatus\b|\bongoing\b|\bcompleted\b|\bupcoming\b|\bended\b|\bover\b|நிலை/.test(normalized)) {
    return "status";
  }
  if (
    /\bdescription\b|\bwhat.*about\b|\babout this event\b|\bpathi sollu\b|\bexplain\b|விவரிக்க|விவரம்|விளக்கம்|எதைப் பற்றி/.test(
      normalized
    )
  ) {
    return "description";
  }
  if (
    /\bactivities?\b|\bsuitable\b|\bparticipate\b|\bparticipants?\b|\bstudents?\b|\bspecial\b|\bpurpose\b|\bwhat should i know\b|\bbefore attending\b|\bfacilities\b/.test(
      normalized
    )
  ) {
    return "interpretation";
  }
  if (
    /\btell me about\b|\bwhat is\b|\bdetails of\b|\bmore about\b|\btell me more\b|\bmore details\b|\bwhat about\b|பற்றி சொல்ல/.test(
      normalized
    )
  ) {
    return "summary";
  }
  return null;
}

function appendClosingGreeting(answer, { history = [], message = "" } = {}) {
  const tamil = /[\u0B80-\u0BFF]/.test(message);
  const closings = tamil ? TAMIL_CLOSING_GREETINGS : CLOSING_GREETINGS;
  const cleanAnswer = String(answer || "")
    .replace(
      /(?:\s*(?:Have a wonderful day!|Happy exploring with Eventora!|Thank you for choosing Eventora!|Enjoy your event!|We're happy to help\. Have a great day!|இனிய நாளாக அமையட்டும்!|Eventora-வுடன் மகிழ்ச்சியாக நிகழ்ச்சிகளைத் தேடுங்கள்!|Eventora-வைத் தேர்ந்தெடுத்ததற்கு நன்றி!|நிகழ்ச்சியை மகிழ்ச்சியாக அனுபவியுங்கள்!))+\s*$/iu,
      ""
    )
    .trim();
    const endingType =
      getConversationEndingType(message) ||
      (getCancellationPhase(message, history) === "confirmation" &&
      isCancellationDeclined(message)
        ? "done"
        : "");

  if (!endingType || /[?？]/.test(cleanAnswer)) {
    return cleanAnswer;
  }

  const previousAnswer = [...history]
    .reverse()
    .find((item) => item.role === "assistant")?.content;
  const previousClosing = closings.find((closing) =>
    String(previousAnswer || "").trim().endsWith(closing)
  );
  const previousIndex = previousClosing ? closings.indexOf(previousClosing) : -1;
  const closing = closings[(previousIndex + 1) % closings.length];

  return `${cleanAnswer}\n\n${closing}`;
}

function getConversationEndingType(message) {
  const normalized = normalizeText(message);
  if (
    /^(?:(?:no )?(?:that s all|that is all|that s it|that is it|nothing else|all done)(?: (?:thank you|thanks))?|(?:thank you|thanks)(?: (?:that s all|that is all|that s it|that is it|nothing else|all done)| so much| a lot)?|no (?:thanks|thank you)|(?:goodbye|bye|see you|take care)(?: for now| soon| later)?)$/.test(
      normalized
    )
  ) {
    return /^(?:goodbye|bye|see you|take care)/.test(normalized)
      ? "farewell"
      : /^(?:thank you|thanks|no thanks|no thank you)/.test(normalized) ||
          /(?:thank you|thanks)$/.test(normalized)
        ? "thanks"
        : "done";
  }

  if (
    /^(?:நன்றி|மிக்க நன்றி|அவ்வளவுதான்|அவ்வளவு தான்|போதும்|பிரியாவிடை)$/.test(
      normalized
    )
  ) {
    return normalized === "பிரியாவிடை" ? "farewell" : "thanks";
  }

  return "";
}

function getConversationEndingResponse(message) {
  const endingType = getConversationEndingType(message);
  if (!endingType) {
    return null;
  }

  if (/[\u0B80-\u0BFF]/.test(message)) {
    return endingType === "farewell"
      ? "விடைபெறுகிறேன்!"
      : "உதவியதில் மகிழ்ச்சி!";
  }

  if (endingType === "farewell") {
    return "Goodbye!";
  }
  if (endingType === "done") {
    return "Understood. I'm here whenever you need help.";
  }
  return "You're welcome!";
}

function getCancellationPhase(message, history = []) {
  const lastAssistantMessage = [...history]
    .reverse()
    .find((item) => item.role === "assistant");
  const lastContent = String(lastAssistantMessage?.content || "");

  if (
    !lastContent.includes(CANCELLATION_CONFIRMATION_PROMPT) &&
    getConversationEndingType(message)
  ) {
    return "";
  }

  if (
    lastAssistantMessage?.bookingIds?.length &&
    lastContent.includes(CANCELLATION_CONFIRMATION_PROMPT)
  ) {
    return "confirmation";
  }
  if (
    lastAssistantMessage?.bookingIds?.length &&
    lastContent.includes(CANCELLATION_CHOICE_PROMPT)
  ) {
    return "event";
  }
  if (lastContent.includes(CANCELLATION_EVENT_PROMPT)) {
    return "event";
  }
  if (
    /\bcancel\b|\bcancellation\b|\brefund\b|ரத்து|ரத்து செய்ய/.test(
      normalizeText(message)
    )
  ) {
    return "start";
  }

  return "";
}

function isCancellationConfirmed(message) {
  const normalized = normalizeText(message);
  return /^(yes|yeah|yep|sure|confirm|confirmed|proceed|go ahead|do it|yes please|yes cancel|cancel it|ஆம்|சரி|செய்யுங்கள்)$/.test(
    normalized
  );
}

function isCancellationDeclined(message) {
  const normalized = normalizeText(message);
  return /^(?:no|no thanks|no thank you|not now|do not|dont|stop|no that s all(?: thank you| thanks)?|no that is all(?: thank you| thanks)?|no that s it(?: thank you| thanks)?|வேண்டாம்)$/.test(
    normalized
  );
}

function getCancellationEvent(booking, events) {
  const eventId = String(booking.eventId || "");
  const event = events.find((item) => item._id === eventId);
  if (event) {
    return event;
  }

  return {
    _id: eventId,
    name: String(booking.eventName || ""),
    category: "",
    date: "",
    time: "",
    venue: "",
    location: "",
    description: "",
    status: "",
    startsAt: null,
    countdown: "",
  };
}

function getCancellationDate(event, timeZone, tamil) {
  if (!event.startsAt) {
    return "";
  }

  return new Intl.DateTimeFormat(tamil ? "ta-IN" : "en-IN", {
    timeZone,
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(event.startsAt));
}

function getCancellationAvailability(event, now, timeZone) {
  if (!event?.startsAt) {
    return { available: false, reason: "date-unavailable" };
  }

  const toDateKey = (date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => part.value)
      .join("-");

  const eventDateKey = toDateKey(new Date(event.startsAt));
  const [year, month, day] = eventDateKey.split("-").map(Number);
  const deadline = new Date(Date.UTC(year, month - 1, day - 5));
  const deadlineKey = `${deadline.getUTCFullYear()}-${String(
    deadline.getUTCMonth() + 1
  ).padStart(2, "0")}-${String(deadline.getUTCDate()).padStart(2, "0")}`;
  const todayKey = toDateKey(now instanceof Date ? now : new Date(now));
  const deadlineDate = new Date(`${deadlineKey}T00:00:00.000Z`);
  const todayDate = new Date(`${todayKey}T00:00:00.000Z`);

  return {
    available: todayKey <= deadlineKey,
    deadlineKey,
    remainingDays: Math.max(
      0,
      Math.round((deadlineDate.getTime() - todayDate.getTime()) / 86400000)
    ),
  };
}

function formatDateKey(dateKey, tamil = false) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Intl.DateTimeFormat(tamil ? "ta-IN" : "en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function resolveCancellationResponse({
  message,
  history,
  bookings,
  events,
  now,
  timeZone,
}) {
  const phase = getCancellationPhase(message, history);
  if (!phase) {
    return null;
  }

  const tamil = /[\u0B80-\u0BFF]/.test(message);
  if (phase === "start") {
    return {
      answer: tamil
        ? "சரி! எந்த நிகழ்ச்சியை ரத்து செய்ய விரும்புகிறீர்கள்?"
        : CANCELLATION_EVENT_PROMPT,
      events: [],
    };
  }

  const allBookings = Array.isArray(bookings) ? bookings : [];
  const candidates = allBookings.map((booking) => ({
    booking,
    event: getCancellationEvent(booking, events),
  }));

  if (phase === "confirmation") {
    const confirmation = [...history]
      .reverse()
      .find(
        (item) =>
          item.role === "assistant" &&
          item.bookingIds?.length &&
          item.content.includes(CANCELLATION_CONFIRMATION_PROMPT)
      );
    const selected = candidates.find(
      ({ booking }) =>
        String(booking._id) === String(confirmation?.bookingIds?.[0])
    );

    if (!selected || selected.booking.status !== "Confirmed") {
      return {
        answer: tamil
          ? "இந்த booking இனி உறுதிசெய்யப்பட்ட நிலையில் இல்லை. உங்கள் My Bookings பக்கத்தைச் சரிபார்க்கவும்."
          : "This booking is no longer confirmed. Please check My Bookings for its current status.",
        events: [],
      };
    }

    if (isCancellationDeclined(message)) {
      return {
        answer: tamil
          ? `சரி, ${selected.event.name} booking-ஐ ரத்து செய்ய மாட்டேன்.`
          : `Okay, I won't cancel your booking for ${selected.event.name}.`,
        events: [],
      };
    }

    if (!isCancellationConfirmed(message)) {
      return {
        answer: tamil
          ? `ரத்து செய்ய "ஆம்" அல்லது வேண்டாம் எனத் தெரிவிக்கவும். ${CANCELLATION_CONFIRMATION_PROMPT}`
          : `Please reply yes or no. ${CANCELLATION_CONFIRMATION_PROMPT}`,
        events: [{ ...selected.event, bookingId: String(selected.booking._id) }],
      };
    }

    if (!selected.event.date || !selected.event.startsAt) {
      return {
        answer: tamil
          ? "நிகழ்ச்சியின் தேதியை Eventora பதிவுகளில் சரிபார்க்க முடியவில்லை; எனவே booking-ஐ ரத்து செய்ய முடியாது."
          : "I can't verify the event date in Eventora, so I can't submit this cancellation.",
        events: [],
      };
    }

    if (selected.event.status === "Completed") {
      return {
        answer: tamil
          ? `${selected.event.name} நிகழ்ச்சி நிறைவடைந்துள்ளது; booking-ஐ ரத்து செய்ய முடியாது.`
          : `${selected.event.name} has already taken place, so the booking can't be cancelled.`,
        events: [],
      };
    }

    const availability = getCancellationAvailability(
      selected.event,
      now,
      timeZone
    );
    if (!availability.available) {
      const deadline = formatDateKey(availability.deadlineKey, tamil);
      return {
        answer: tamil
          ? `மன்னிக்கவும்! ${deadline}-க்கான cancellation deadline கடந்துவிட்டதால் ${selected.event.name} booking-ஐ இனி ரத்து செய்ய முடியாது. நிகழ்ச்சிக்கு குறைந்தது 5 நாட்கள் முன்பாக ரத்து செய்ய வேண்டும்.`
          : `Sorry! Cancellation is no longer available for ${selected.event.name} because the cancellation deadline (${deadline}) has passed. Bookings must be cancelled at least 5 days before the event date.`,
        events: [],
      };
    }

    return {
      answer: tamil
        ? `${selected.event.name} booking-க்கான ரத்து கோரிக்கையைச் சமர்ப்பிக்கிறேன்.`
        : `I'll submit the cancellation for your ${selected.event.name} booking now.`,
      events: [
        {
          ...selected.event,
          bookingId: String(selected.booking._id),
          cancellationAction: "cancel",
        },
      ],
    };
  }

  if (phase !== "event") {
    return null;
  }

  const confirmedBookings = candidates.filter(
    ({ booking }) => booking.status === "Confirmed"
  );
  const activeMatches = rankEventNameMatches(
    confirmedBookings.map(({ event }) => event),
    message
  );
  if (!activeMatches.length) {
    const cancelledMatches = rankEventNameMatches(
      candidates
        .filter(({ booking }) => booking.status === "Cancelled")
        .map(({ event }) => event),
      message
    );
    if (cancelledMatches.length) {
      return {
        answer: tamil
          ? `உங்கள் ${cancelledMatches[0].event.name} booking ஏற்கனவே ரத்து செய்யப்பட்டுள்ளது.`
          : `Your booking for ${cancelledMatches[0].event.name} has already been cancelled.`,
        events: [],
      };
    }

    return {
      answer: tamil
        ? "உங்கள் bookings-ல் அந்த நிகழ்ச்சிக்கான உறுதிசெய்யப்பட்ட booking கிடைக்கவில்லை."
        : "I couldn't find a confirmed booking for that event in your bookings.",
      events: [],
    };
  }

  const matchedBookings = activeMatches.map(({ event }) =>
    confirmedBookings.find(({ event: candidate }) => candidate === event)
  );
  if (
    activeMatches.length > 1 &&
    activeMatches[0].score - activeMatches[1].score < 12
  ) {
    const choices = matchedBookings.filter(Boolean).slice(0, 2);
    const labels = choices.map(
      ({ event }) => `${event.name}${event.date ? ` (${event.date})` : ""}`
    );
    return {
      answer: tamil
        ? `பல நிகழ்ச்சிகள் பொருந்துகின்றன: ${labels.join(", ")}. எந்த நிகழ்ச்சி booking-ஐ ரத்து செய்ய விரும்புகிறீர்கள்?`
        : `I found several matching events in your confirmed bookings: ${labels.join(", ")}. ${CANCELLATION_CHOICE_PROMPT}`,
      events: choices.map(({ booking, event }) => ({
        ...event,
        bookingId: String(booking._id),
      })),
    };
  }

  const selected = matchedBookings[0];
  if (!selected) {
    return {
      answer: tamil
        ? "பொருந்தும் booking-ஐ அடையாளம் காண முடியவில்லை. நிகழ்ச்சியின் முழுப் பெயரைச் சொல்லவும்."
        : "I couldn't identify the matching booking. Please provide the full event name.",
      events: [],
    };
  }

  const { booking, event } = selected;
  if (!event.date || !event.startsAt) {
    return {
      answer: tamil
        ? `${event.name} booking உள்ளது; ஆனால் நிகழ்ச்சியின் தேதியைச் சரிபார்க்க முடியவில்லை.`
        : `I found your booking for ${event.name}, but the event date is not available in the event records.`,
      events: [],
    };
  }
  if (event.status === "Completed") {
    return {
      answer: tamil
        ? `${event.name} நிகழ்ச்சி ஏற்கனவே நிறைவடைந்துள்ளது.`
        : `${event.name} has already taken place, so the booking can't be cancelled.`,
      events: [],
    };
  }

  const date = getCancellationDate(event, timeZone, tamil);
  const availability = getCancellationAvailability(event, now, timeZone);
  if (!availability.available) {
    const deadline = formatDateKey(availability.deadlineKey, tamil);
    return {
      answer: tamil
        ? `மன்னிக்கவும்! ${event.name} booking-ஐ ரத்து செய்ய முடியாது. நிகழ்ச்சி ${date} அன்று நடைபெறும்; cancellation deadline (${deadline}) கடந்துவிட்டது.`
        : `Sorry! Cancellation is no longer available for ${event.name}. The event is on ${date}, and the cancellation deadline (${deadline}) has passed. Bookings must be cancelled at least 5 days before the event date.`,
      events: [],
    };
  }

  const deadline = formatDateKey(availability.deadlineKey, tamil);
  const remainingText =
    availability.remainingDays === 1
      ? "1 day remaining"
      : `${availability.remainingDays} days remaining`;
  return {
    answer: tamil
      ? `ஆம், ${event.name} booking-ஐ ரத்து செய்யலாம். நிகழ்ச்சி ${date} அன்று நடைபெறுகிறது. Cancellation deadline ${deadline}. ${remainingText === "1 day remaining" ? "1 நாள் உள்ளது" : `${availability.remainingDays} நாட்கள் உள்ளன`}. Refunds are handled according to the applicable refund policy. ${CANCELLATION_CONFIRMATION_PROMPT}`
      : `You can still cancel your ${event.name} booking. You have ${remainingText} to cancel before the cancellation deadline (${deadline}). Refunds are available according to the applicable refund policy. ${CANCELLATION_CONFIRMATION_PROMPT}`,
    events: [{ ...event, bookingId: String(booking._id) }],
  };
}

function getFaqResponse(message) {
  const normalized = normalizeText(message);
  const tamil = /[\u0B80-\u0BFF]/.test(message);
  const tanglish =
    /\b(epdi|eppadi|enga|enaku|iruka|nadatha|seiya|panrathu|pannalam|eppo|evlo|ethana|enna|vagai)\b/.test(
      normalized
    );

  if (
    /\bphone\b|\bphone number\b|\bcall\b|\bcontact number\b|தொலைபேசி|எண்\b/.test(
      normalized
    )
  ) {
    return SUPPORT_CONTACT_ANSWER;
  }
  if (
    /\bemail\b|\bemail address\b|மின்னஞ்சல்/.test(normalized)
  ) {
    return SUPPORT_CONTACT_ANSWER;
  }
  if (
    /\bcontact\b|\bsupport\b|\bteam\b|\bmessage\b|\bsend.*message\b|தொடர்பு|செய்தி அனுப்பு/.test(
      normalized
    )
  ) {
    return SUPPORT_CONTACT_ANSWER;
  }
  if (
    /\borganis(e|er|ing|ation)\b|\borganiz(e|er|ing|ation)\b|\borganize\b|\bhost.*event\b|\bsubmit.*event request\b|\bevent request\b|நிகழ்ச்சி.*நடத்த|நிகழ்ச்சி.*ஏற்பாடு/.test(
      normalized
    )
  ) {
    return tamil || tanglish
      ? "Eventora-வில் நிகழ்ச்சி ஏற்பாடு செய்வது எளிது!\n\n1. மேலே உள்ள navigation bar-இல் 'Organize Event' என்பதைத் தேர்ந்தெடுக்கவும்.\n2. Event request form-ஐத் திறக்கவும்.\n3. Organizer name, email, phone, event name, category, event date, location, expected participants, ticket fee மற்றும் description ஆகியவற்றை நிரப்பவும். Estimated budget விருப்பமானது.\n4. தகவல்களை சரிபார்த்து form-ஐச் சமர்ப்பிக்கவும்.\n\nஉங்கள் கோரிக்கையை Eventora குழு பரிசீலித்து, மேலும் தகவலுக்கு மின்னஞ்சலில் தொடர்புகொள்ளும்."
      : "Organizing an event with Eventora is simple!\n\n1. Go to the 'Organize Event' option in the top navigation bar.\n2. Open the event request form.\n3. Fill in the required event details: organizer name, email, phone, event name, category, event date, location, expected participants, ticket fee, and description. Estimated budget is optional.\n4. Review your information and submit the form.\nOnce you submit your request, our Eventora team will review it and contact you through email with further information.";
  }
  if (
    /\bbooking status\b|\bstatus of (my|the) booking\b|\bcheck.*booking\b/.test(
      normalized
    )
  ) {
    return tamil || tanglish
      ? "உங்கள் booking விவரங்களை /mybookings பக்கத்தில் பார்க்கலாம். தற்போதைய பக்கம் தனியான booking-status புலத்தை காட்டவில்லை."
      : "Open /mybookings to review your booking details. The current page does not display a separate booking-status field.";
  }
  if (
    /\bmy bookings\b|\bbooking history\b|\bwhere\b.*\b(bookings?|tickets?)\b|\bview.*bookings\b|என்.*(booking|ticket)/.test(
      normalized
    )
  ) {
    return tamil || tanglish
      ? "உங்கள் bookings மற்றும் tickets பார்க்க navigation-இல் 'My Bookings' என்பதைத் தேர்ந்தெடுக்கவும் அல்லது /mybookings பக்கத்திற்குச் செல்லவும்."
      : "Open 'My Bookings' from the navigation bar or go to /mybookings to view your bookings and ticket details.";
  }
  if (
    /\bbook\b|\bbooking\b|\btickets?\b|\breserve\b|பதிவு செய்|டிக்கெட்/.test(
      normalized
    )
  ) {
    return tamil || tanglish
      ? "முதலில் Events பக்கத்தில் நிகழ்ச்சியைத் தேர்ந்தெடுத்து Book Now என்பதை அழுத்தவும். Booking-க்கு sign in தேவை. அதிகபட்சம் 4 tickets வரை தேர்வு செய்து, ஒவ்வொரு attendee-க்கும் name, email, phone கொடுத்து form-ஐ சமர்ப்பிக்கவும்."
      : "Choose an event from the Events page and select Book Now. You must be signed in to book. The form allows up to 4 tickets; enter a name, email, and phone number for each attendee, then submit it.";
  }
  if (
    /\bprofile\b|\bupdate.*account\b|\bedit.*(name|phone|bio)\b|சுயவிவரம்|விவரங்களை.*மாற்ற/.test(
      normalized
    )
  ) {
    return tamil || tanglish
      ? "உங்கள் profile-ஐ மாற்ற /profile பக்கத்திற்குச் சென்று Personal Information-ஐ edit செய்து Save செய்யுங்கள்."
      : "Go to /profile, edit your Personal Information, and select Save to update your profile.";
  }
  if (
    /\blog ?out\b|\bsign ?out\b|\blogout\b|வெளியேறு/.test(normalized)
  ) {
    return tamil || tanglish
      ? "மேலே உள்ள Sign Out control-ஐத் தேர்ந்தெடுக்கவும்; அல்லது /profile பக்கத்தில் Sign Out-ஐத் தேர்வு செய்யலாம்."
      : "Select Sign Out in the top navigation, or use the Sign Out option on your /profile page.";
  }
  if (
    /\bhow.*eventora work\b|\bhow.*use eventora\b|\bwhat is eventora\b|eventora எப்படி/.test(
      normalized
    )
  ) {
    return tamil || tanglish
      ? "Eventora-வில் நிகழ்ச்சிகளை browse செய்து tickets book செய்யலாம். நிகழ்ச்சி நடத்த விரும்பினால் Organize Event request சமர்ப்பிக்கவும்; குழு அதை பரிசீலிக்கும். உங்கள் bookings-ஐ My Bookings பக்கத்தில் பார்க்கலாம்."
      : "Eventora lets you browse events and book tickets. If you want to host an event, submit an Organize Event request for the team to review. You can view your bookings on the My Bookings page.";
  }

  return null;
}

function formatCountdownDays(event, now, timeZone) {
  if (!event.startsAt || event.status !== "Upcoming") {
    return event.status === "Ongoing"
      ? "This event is ongoing."
      : event.status === "Completed"
        ? "This event has already completed."
        : "A countdown is not available for this event.";
  }

  const eventDate = getLocalDate(new Date(event.startsAt).getTime(), timeZone);
  const today = getLocalDate(now.getTime(), timeZone);
  const [year, month, day] = eventDate.split("-").map(Number);
  const [todayYear, todayMonth, todayDay] = today.split("-").map(Number);
  const daysLeft =
    (Date.UTC(year, month - 1, day) -
      Date.UTC(todayYear, todayMonth - 1, todayDay)) /
    86400000;

  return daysLeft === 0 ? "Today." : `${daysLeft} day${daysLeft === 1 ? "" : "s"} left.`;
}

function formatEventDetails(event, now, timeZone, tamil) {
  const labels = tamil
    ? {
        name: "நிகழ்ச்சி",
        category: "வகை",
        date: "தேதி",
        time: "நேரம்",
        venue: "அரங்கு",
        location: "இடம்",
        description: "விளக்கம்",
        status: "நிலை",
        countdown: "மீதமுள்ள நாட்கள்",
      }
    : {
        name: "Event",
        category: "Category",
        date: "Date",
        time: "Time",
        venue: "Venue",
        location: "Location",
        description: "Description",
        status: "Status",
        countdown: "Countdown",
      };
  const rows = [
    [labels.name, event.name],
    [labels.category, event.category],
    [labels.date, event.date],
    [labels.time, event.time],
    [labels.venue, event.venue],
    [labels.location, event.location],
    [labels.description, event.description],
    [labels.status, event.status],
  ].filter(([, value]) => value);

  if (event.status === "Upcoming") {
    rows.push([
      labels.countdown,
      `${event.countdown || formatCountdownDays(event, now, timeZone)}`,
    ]);
  }

  return rows.map(([label, value]) => `${label}: ${value}`).join("\n");
}

function getClarification(matches, tamil) {
  const names = matches
    .slice(0, 5)
    .map(({ event }) => `${event.name}${event.category ? ` (${event.category})` : ""}`);
  return tamil
    ? `எந்த நிகழ்ச்சியை குறிப்பிடுகிறீர்கள்? பொருந்தக்கூடியவை: ${names.join(", ")}.`
    : `I found several possible events. Which one do you mean: ${names.join(", ")}?`;
}

function resolveChatbotResponse({
  message,
  history = [],
  events,
  bookings = [],
  now,
  timeZone,
}) {
  const response = resolveChatbotResponseContent({
    message,
    history,
    events,
    bookings,
    now,
    timeZone,
  });
  if (response.useModel) {
    return response;
  }
  return {
    ...response,
    answer: appendClosingGreeting(response.answer, { history, message }),
  };
}

function resolveChatbotResponseContent({
  message,
  history = [],
  events,
  bookings = [],
  now,
  timeZone,
}) {
  const policyResponse = getEventBookingPolicyResponse(message, history);
  if (policyResponse) {
    return { answer: policyResponse, events: [] };
  }

  const cancellationResponse = resolveCancellationResponse({
    message,
    history,
    bookings,
    events: Array.isArray(events) ? events : [],
    now: now instanceof Date ? now : new Date(),
    timeZone: timeZone || "UTC",
  });
  if (cancellationResponse) {
    return cancellationResponse;
  }

  const endingResponse = getConversationEndingResponse(message);
  if (endingResponse) {
    return { answer: endingResponse, events: [] };
  }

  const normalized = normalizeText(message);
  const tamil = /[\u0B80-\u0BFF]/.test(message);

  if (/^(hi|hello|hey|start|help|welcome)$/.test(normalized)) {
    return {
      answer:
        "Hi! Welcome to Eventora! 👋\n\nHow can I help you today?\n\nAre you interested in organizing an event, booking an event, or sharing your experience with us?",
      events: [],
      options: [
        { label: "Organize an Event", value: "Organize an Event" },
        { label: "Book an Event", value: "Book an Event" },
        { label: "Give a Review", value: "Give a Review" },
      ],
    };
  }

  if (/organize (?:an )?event|organis(?:e|ing) (?:an )?event|host.*event|event request/.test(normalized)) {
    return {
      answer:
        "Organizing an event with Eventora is simple! That's wonderful! Would you like to organize an event with Eventora?\n\nYou can submit your event request through our Organize Event page.\n\n1. Open the Eventora website.\n2. Find the \"Organize Event\" option in the navigation bar.\n3. Open the event organization form.\n4. Fill in the required event details: organizer name, email, phone, event name, category, event date, location, expected participants, ticket fee, and description. Estimated budget is optional.\n5. Submit the form.\n\nOnce you submit your event request, our Eventora team will review the submitted details and contact you through your registered email regarding the request and its status.",
      events: [],
      options: [{ label: "Organize Event", value: "/organizer-events", type: "navigation" }],
    };
  }

  if (/give (?:a |an )?review|share (?:my |an )?experience|write (?:a )?review/.test(normalized)) {
    return {
      answer:
        "We'd love to hear about your experience with Eventora. Open the website's review/contact section and submit your name, email, role, and review.",
      events: [],
      options: [{ label: "Give a Review", value: "/comments", type: "navigation" }],
    };
  }

  if (/^(?:book an event|book event|browse events|browse tickets)$/.test(normalized)) {
    const categories = [...new Set(
      (Array.isArray(events) ? events : [])
        .map((event) => String(event.category || "").trim())
        .filter(Boolean)
    )].sort((left, right) => left.localeCompare(right));

    if (!categories.length) {
      return {
        answer: "Sure! What type of event are you interested in booking? There are currently no event categories listed.",
        events: [],
        options: [],
      };
    }

    return {
      answer: "Sure! What type of event are you interested in booking?",
      events: [],
      options: categories.map((category) => ({ label: category, value: category })),
    };
  }

  if (isContactSupportQuestion(message)) {
    return {
      answer: SUPPORT_CONTACT_ANSWER,
      events: [],
      options: [
        { label: "Contact page", value: "/contact", type: "navigation" },
      ],
    };
  }

  const intent = getEventIntent(message);
  const explicitMatches = rankEventNameMatches(events, message);
  const faqAnswer = getFaqResponse(message);
  const eventFactIntents = new Set([
    "date",
    "weekday",
    "tomorrow",
    "today",
    "time",
    "location",
    "category",
    "status",
    "description",
    "details",
    "countdown",
    "interpretation",
    "summary",
  ]);
  if (
    faqAnswer &&
    !(explicitMatches.length && eventFactIntents.has(intent))
  ) {
    return { answer: faqAnswer, events: [] };
  }

  const categoryTerms = getCategoryTerms(message, events);
  const requestedDateRange = getRequestedDateRange(message, now, timeZone);
  const listEvents = selectEventList(events, message, now, timeZone);
  const explicitNameRequest =
    explicitMatches.length > 0 &&
    !/\bevents\b|\b(any|all|every|recommend|suggest|upcoming|ongoing|completed)\b/.test(
      normalizeText(message)
    );
  if (
    listEvents &&
    !explicitMatches.some(({ score }) => score === 1000) &&
    !explicitNameRequest
  ) {
    if (!listEvents.length) {
      return {
        answer: tamil
          ? "அந்தத் தேதிக்கோ வகைக்கோ பொருந்தும் நிகழ்ச்சிகள் தற்போது இல்லை."
          : "I couldn't find any events matching that category, status, or date range.",
        events: [],
      };
    }

    return {
      answer: tamil
        ? `${listEvents.length} பொருந்தும் நிகழ்ச்சி${listEvents.length === 1 ? "" : "கள்"} கிடைத்தன.`
        : `Here ${listEvents.length === 1 ? "is" : "are"} ${listEvents.length} matching event${listEvents.length === 1 ? "" : "s"}.`,
      events: listEvents,
    };
  }

  let matches = explicitMatches;
  const nameQueryTokens = getTokens(message)
    .map((token) => CATEGORY_ALIASES.get(token) || token)
    .filter(
      (token) =>
        !KNOWN_CATEGORIES.includes(token) && !TAMIL_CATEGORY_ALIASES.has(token)
    );
  const hasNamedEventQuery = nameQueryTokens.length > 0;
  if (!matches.length && intent) {
    for (const item of (hasNamedEventQuery ? [] : [...history]).reverse()) {
      if (item.role === "assistant" && item.eventIds?.length) {
        matches = events
          .filter((event) => item.eventIds.includes(event._id))
          .map((event) => ({ event, score: 1000 }));
        if (matches.length) {
          break;
        }
      }
      if (item.role === "user") {
        const previousMatches = rankEventNameMatches(events, item.content);
        if (previousMatches.length) {
          matches = previousMatches;
          break;
        }
      }
    }
  }

  if (intent === "comparison" || intent === "earliest") {
    const comparedEvents = matches.slice(0, 2).map(({ event }) => event);
    if (comparedEvents.length >= 2) {
      if (intent === "earliest" && comparedEvents.some((event) => !event.startsAt)) {
        return {
          answer: tamil
            ? "ஒரு நிகழ்ச்சியின் தேதி கிடைக்காததால் எது முதலில் நடைபெறும் என்பதை உறுதிப்படுத்த முடியவில்லை."
            : "I can’t determine which event happens first because a date is missing for one of them.",
          events: comparedEvents,
        };
      }
      const sorted = comparedEvents.sort(
        (left, right) =>
          (left.startsAt ? new Date(left.startsAt).getTime() : Infinity) -
          (right.startsAt ? new Date(right.startsAt).getTime() : Infinity)
      );
      if (intent === "earliest") {
        return {
          answer: tamil
            ? `${sorted[0].name} முதலில் நடைபெறும் (${sorted[0].date}${sorted[0].time ? `, ${sorted[0].time}` : ""}).`
            : `${sorted[0].name} happens first (${sorted[0].date}${sorted[0].time ? `, ${sorted[0].time}` : ""}).`,
          events: [sorted[0]],
        };
      }

      const describe = (event) =>
        [
          event.name,
          event.category && `Category: ${event.category}`,
          event.date && `Date: ${event.date}`,
          event.time && `Time: ${event.time}`,
          event.venue && `Venue: ${event.venue}`,
          event.location && `Location: ${event.location}`,
          event.status && `Status: ${event.status}`,
        ]
          .filter(Boolean)
          .join(" — ");
      return {
        answer: sorted.map(describe).join("\n"),
        events: sorted,
      };
    }
    if (intent === "comparison") {
      return {
        answer: tamil
          ? "ஒப்பிட வேண்டிய இரண்டு நிகழ்ச்சிகளின் பெயர்களையும் சொல்லுங்கள்."
          : "Please tell me the names of the two events you’d like to compare.",
        events: [],
      };
    }
  }

  if (matches.length > 1 && matches[0].score - matches[1].score < 12) {
    return {
      answer: getClarification(matches, tamil),
      events: [],
    };
  }

  if (intent === "earliest" && !matches.length) {
    const upcoming = selectEventList(events, "Show upcoming events", now, timeZone);
    if (upcoming.length) {
      const first = upcoming[0];
      return {
        answer: tamil
          ? `${first.name} முதலில் நடைபெறும் (${first.date}${first.time ? `, ${first.time}` : ""}).`
          : `${first.name} is the next upcoming event (${first.date}${first.time ? `, ${first.time}` : ""}).`,
        events: [first],
      };
    }
    return {
      answer: tamil
        ? "தற்போது வரவிருக்கும் நிகழ்ச்சிகள் இல்லை."
        : "There are no upcoming events at the moment.",
      events: [],
    };
  }

  if (matches.length) {
    const event = matches[0].event;
    const normalized = normalizeText(message);
    if (!intent && isEventRelatedQuestion(message)) {
      return { answer: EVENT_INFO_FALLBACK, events: [] };
    }
    const eventIntent = intent || "summary";

    if (eventIntent === "date") {
      return {
        answer: event.date || EVENT_INFO_FALLBACK,
        events: [],
      };
    }
    if (eventIntent === "weekday") {
      const parsed = event.startsAt ? new Date(event.startsAt) : null;
      const weekday = parsed
        ? new Intl.DateTimeFormat(tamil ? "ta-IN" : "en-US", {
            timeZone,
            weekday: "long",
          }).format(parsed)
        : "";
      return {
        answer: weekday
          ? `${weekday}, ${event.date}`
          : EVENT_INFO_FALLBACK,
        events: [],
      };
    }
    if (eventIntent === "tomorrow" || eventIntent === "today") {
      if (!event.startsAt) {
        return { answer: EVENT_INFO_FALLBACK, events: [] };
      }
      const target = event.startsAt
        ? getLocalDate(new Date(event.startsAt).getTime(), timeZone)
        : "";
      const today = getLocalDate(now.getTime(), timeZone);
      const targetDate =
        eventIntent === "tomorrow" ? shiftDate(today, 1) : today;
      const isTargetDate = Boolean(target && target === targetDate);
      return {
        answer: tamil
          ? isTargetDate
            ? eventIntent === "tomorrow"
              ? "ஆம், இந்த நிகழ்ச்சி நாளை நடைபெறும்."
              : "ஆம், இந்த நிகழ்ச்சி இன்று நடைபெறும்."
            : eventIntent === "tomorrow"
              ? "இல்லை, இந்த நிகழ்ச்சி நாளை நடைபெறவில்லை."
              : "இல்லை, இந்த நிகழ்ச்சி இன்று நடைபெறவில்லை."
          : isTargetDate
            ? eventIntent === "tomorrow"
              ? "Yes, this event is tomorrow."
              : "Yes, this event is today."
            : eventIntent === "tomorrow"
              ? "No, this event is not tomorrow."
              : "No, this event is not today.",
        events: [],
      };
    }
    if (eventIntent === "time") {
      return {
        answer: event.time || EVENT_INFO_FALLBACK,
        events: [],
      };
    }
    if (eventIntent === "location") {
      const location = /\bvenue\b/.test(normalized)
        ? event.venue || event.location
        : event.location || event.venue;
      return {
        answer: location || EVENT_INFO_FALLBACK,
        events: [],
      };
    }
    if (eventIntent === "category") {
      return {
        answer: event.category || EVENT_INFO_FALLBACK,
        events: [],
      };
    }
    if (eventIntent === "status") {
      return {
        answer:
          tamil && event.status === "Upcoming"
            ? "வரவிருக்கும்"
            : tamil && event.status === "Ongoing"
              ? "நடந்து கொண்டிருக்கிறது"
              : tamil && event.status === "Completed"
                ? "நிறைவடைந்தது"
                : event.status || EVENT_INFO_FALLBACK,
        events: [],
      };
    }
    if (eventIntent === "description") {
      return {
        answer: event.description || EVENT_INFO_FALLBACK,
        events: [],
      };
    }
    if (eventIntent === "interpretation") {
      if (!event.description) {
        return { answer: EVENT_INFO_FALLBACK, events: [] };
      }
      return {
        useModel: true,
        event,
        events: [],
      };
    }
    if (eventIntent === "countdown") {
      if (!event.startsAt) {
        return { answer: EVENT_INFO_FALLBACK, events: [] };
      }
      const asksForDays =
        /\bhow many days\b|\bdays left\b|\bdays until\b|\b(evlo|ethana|eththanai) naal\b|\bnaal.*irukku\b|நாள்.*மீதம்/.test(
          normalized
        );
      return {
        answer:
          asksForDays || !event.startsAt || event.status !== "Upcoming"
            ? formatCountdownDays(event, now, timeZone)
            : event.countdown || formatCountdownDays(event, now, timeZone),
        events: [],
      };
    }
    if (eventIntent === "details") {
      return {
        answer: formatEventDetails(event, now, timeZone, tamil),
        events: [],
      };
    }

    return {
      useModel: true,
      event,
      events: [],
    };
  }

  const normalizedMessage = normalizeText(message);
  const explicitEventQuestion =
    /\bevents?\b/.test(normalizedMessage) ||
    /\btell me about\b|\bdetails of\b|\bmore about\b/.test(normalizedMessage);
  if (
    intent === "summary" &&
    /\bwhat is\b/.test(normalizedMessage) &&
    !explicitEventQuestion
  ) {
    return {
      answer: tamil
        ? "Eventora நிகழ்ச்சிகள், tickets மற்றும் உங்கள் account பயன்பாட்டில் உதவ முடியும். என்ன தேடுகிறீர்கள்?"
        : "I can help with Eventora events, tickets, and account tasks. What would you like to find?",
      events: [],
    };
  }

  if (intent) {
    return {
      answer: EVENT_INFO_FALLBACK,
      events: [],
    };
  }

  if (
    categoryTerms.size ||
    requestedDateRange ||
    getRequestedStatus(message) ||
    /\bevents\b/.test(normalizeText(message))
  ) {
    const list = selectEventList(events, message, now, timeZone) || [];
    return {
      answer: list.length
        ? `Here are ${list.length} matching events.`
        : "I couldn't find any events matching that request.",
      events: list,
    };
  }

  if (isEventRelatedQuestion(message)) {
    return { answer: EVENT_INFO_FALLBACK, events: [] };
  }

  return {
    answer: tamil
      ? "Eventora நிகழ்ச்சிகள், tickets மற்றும் உங்கள் account பயன்பாட்டில் உதவ முடியும். என்ன தேடுகிறீர்கள்?"
      : "I can help with Eventora events, tickets, and account tasks. What would you like to find?",
    events: [],
  };
}

module.exports = {
  appendClosingGreeting,
  dedupeEquivalentEvents,
  getEventBookingPolicyResponse,
  getCancellationPhase,
  getCategoryTerms,
  getEventCollectionIntent,
  getRequestedDateRange,
  rankEventNameMatches,
  resolveTicketAvailabilityQuestion,
  resolveCancellationResponse,
  resolveChatbotResponse,
  selectEventList,
};
