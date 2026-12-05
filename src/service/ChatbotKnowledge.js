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
]);

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
function getTokens(value) {
  return normalizeText(value)
    .split(/\s+/)
    .filter((token) => token && !STOP_WORDS.has(token));
}

function getCategoryTerms(message, events) {
  const normalizedMessage = normalizeText(message);
  const categories = new Set(KNOWN_CATEGORIES);

  for (const event of events) {
    if (event.category) {
      categories.add(normalizeText(event.category));
    }
  }

  const requested = new Set();
  for (const category of categories) {
    if (category && normalizedMessage.includes(category)) {
      requested.add(category);
    }
  }

  for (const [alias, category] of CATEGORY_ALIASES) {
    if (new RegExp(`(^|\\s)${alias}(\\s|$)`, "i").test(normalizedMessage)) {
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
  return CATEGORY_ALIASES.get(category) || category;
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
  const normalizedName = normalizeText(event.name);
  const normalizedMessage = normalizeText(message);

  if (!normalizedName) {
    return 0;
  }
  if (normalizedMessage.includes(normalizedName)) {
    return 1000;
  }

  const nameTokens = normalizedName
    .split(/\s+/)
    .filter((token) => !STOP_WORDS.has(token))
    .map((token) => CATEGORY_ALIASES.get(token) || token);
  const queryTokens = new Set(
    getTokens(message).map((token) => CATEGORY_ALIASES.get(token) || token)
  );
  const matchingTokens = nameTokens.filter((token) => queryTokens.has(token));
  if (!matchingTokens.length) {
    return 0;
  }

  const nameCoverage = matchingTokens.length / nameTokens.length;
  const queryCoverage = matchingTokens.length / Math.max(queryTokens.size, 1);
  const score = nameCoverage * 80 + queryCoverage * 20;
  return queryTokens.size === 1 && matchingTokens.length === 1
    ? Math.max(score, 55)
    : score;
}

function rankEventNameMatches(events, message) {
  return events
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

  const queryTokens = getTokens(message).map(
    (token) => CATEGORY_ALIASES.get(token) || token
  );
  const categoryTokens = new Set(
    [...categoryTerms].flatMap((category) => normalizeText(category).split(/\s+/))
  );
  const contentTokens = queryTokens.filter(
    (token) => !categoryTokens.has(token)
  );
  const matched = events.filter((event) => {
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
        `${event.name} ${event.category} ${event.venue} ${event.location} ${event.description}`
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
  });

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
    /\b(full|complete|all)\s+(details|information)\b|\btell me everything\b/.test(
      normalized
    ) ||
    /முழு விவரம்|முழு தகவல்/.test(normalized)
  ) {
    return "details";
  }
  if (
    /\bhow many days\b|\bdays left\b|\bdays until\b|\bhow long\b|\bcountdown\b|\b(evlo|ethana|eththanai) naal\b|\bnaal.*irukku\b|நாள்.*மீதம்/.test(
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
  if (/\bstatus\b|\bongoing\b|\bcompleted\b|\bupcoming\b|நிலை/.test(normalized)) {
    return "status";
  }
  if (
    /\bdescription\b|\bwhat.*about\b|\babout this event\b|\bpathi sollu\b|விவரிக்க|விவரம்|விளக்கம்|எதைப் பற்றி/.test(
      normalized
    )
  ) {
    return "description";
  }
  if (
    /\btell me about\b|\bwhat is\b|\bdetails of\b|\bmore about\b|பற்றி சொல்ல/.test(
      normalized
    )
  ) {
    return "summary";
  }
  return null;
}

function getFaqResponse(message) {
  const normalized = normalizeText(message);
  const tamil = /[\u0B80-\u0BFF]/.test(message);
  const tanglish =
    /\b(epdi|eppadi|enga|enaku|iruka|nadatha|seiya|panrathu|pannalam|eppo|evlo|ethana|enna|vagai)\b/.test(
      normalized
    );

  if (
    /\bcancel\b|\bcancellation\b|\brefund\b|ரத்து|ரத்து செய்ய/.test(normalized)
  ) {
    return tamil || tanglish
      ? "தற்போதைய My Bookings பக்கத்தில் cancel அல்லது refund செய்யும் வசதி இல்லை. உதவிக்கு Contact Us பக்கத்தில் Eventora குழுவைத் தொடர்புகொள்ளுங்கள்."
      : "The current My Bookings page does not provide a cancellation or refund action. Please contact the Eventora team through the Contact Us page for help.";
  }
  if (
    /\bphone\b|\bphone number\b|\bcall\b|\bcontact number\b|தொலைபேசி|எண்\b/.test(
      normalized
    )
  ) {
    return tamil || tanglish
      ? "Eventora Contact Us பக்கத்தில் +91 98765 43210 என்ற தொலைபேசி எண் பட்டியலிடப்பட்டுள்ளது."
      : "Eventora’s Contact Us page currently lists +91 98765 43210.";
  }
  if (
    /\bemail\b|\bemail address\b|மின்னஞ்சல்/.test(normalized)
  ) {
    return tamil || tanglish
      ? "Eventora Contact Us பக்கத்தில் support@eventmanagement.com என்ற மின்னஞ்சல் பட்டியலிடப்பட்டுள்ளது."
      : "Eventora’s Contact Us page lists support@eventmanagement.com.";
  }
  if (
    /\bcontact\b|\bsupport\b|\bteam\b|\bmessage\b|\bsend.*message\b|தொடர்பு|செய்தி அனுப்பு/.test(
      normalized
    )
  ) {
    return tamil || tanglish
      ? "Eventora குழுவிற்கு செய்தி அனுப்ப /contact பக்கத்தைத் திறந்து உங்கள் பெயர், மின்னஞ்சல், subject மற்றும் message பூர்த்தி செய்து சமர்ப்பிக்கவும். அங்கே support@eventmanagement.com மற்றும் +91 98765 43210 ஆகிய விவரங்களும் பட்டியலிடப்பட்டுள்ளன."
      : "Open the Contact Us page at /contact and submit the form with your name, email, subject, and message. The page lists support@eventmanagement.com and +91 98765 43210.";
  }
  if (
    /\borganis(e|er|ing|ation)\b|\borganiz(e|er|ing|ation)\b|\borganize\b|\bhost.*event\b|\bsubmit.*event request\b|\bevent request\b|நிகழ்ச்சி.*நடத்த|நிகழ்ச்சி.*ஏற்பாடு/.test(
      normalized
    )
  ) {
    return tamil || tanglish
      ? "Eventora-வில் நிகழ்ச்சி ஏற்பாடு செய்வது எளிது!\n\n1. மேலே உள்ள navigation bar-இல் 'Organize Event' என்பதைத் தேர்ந்தெடுக்கவும்.\n2. Event request form-ஐத் திறக்கவும்.\n3. Organizer name, email, phone, event name, category, event date, location, expected participants, ticket fee மற்றும் description ஆகியவற்றை நிரப்பவும். Estimated budget விருப்பமானது.\n4. தகவல்களை சரிபார்த்து form-ஐச் சமர்ப்பிக்கவும்.\n\nஉங்கள் கோரிக்கையை Eventora குழு பரிசீலித்து, மேலும் தகவலுக்கு மின்னஞ்சலில் தொடர்புகொள்ளும்.\n\nEventora-வைத் தேர்ந்தெடுத்ததற்கு நன்றி!"
      : "Organizing an event with Eventora is simple!\n\n1. Go to the 'Organize Event' option in the top navigation bar.\n2. Open the event request form.\n3. Fill in the required event details: organizer name, email, phone, event name, category, event date, location, expected participants, ticket fee, and description. Estimated budget is optional.\n4. Review your information and submit the form.\nOnce you submit your request, our Eventora team will review it and contact you through email with further information.\n\nThank you for choosing Eventora!";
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
  now,
  timeZone,
}) {
  const faqAnswer = getFaqResponse(message);
  if (faqAnswer) {
    return { answer: faqAnswer, events: [] };
  }

  const tamil = /[\u0B80-\u0BFF]/.test(message);
  const categoryTerms = getCategoryTerms(message, events);
  const requestedDateRange = getRequestedDateRange(message, now, timeZone);
  const explicitMatches = rankEventNameMatches(events, message);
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

  const intent = getEventIntent(message);
  let matches = explicitMatches;
  if (!matches.length && intent) {
    for (const item of [...history].reverse()) {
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

  if (matches.length > 1 && matches[0].score - matches[1].score < 12) {
    return {
      answer: getClarification(matches, tamil),
      events: [],
    };
  }

  if (matches.length) {
    const event = matches[0].event;
    const normalized = normalizeText(message);
    const eventIntent = intent || "summary";

    if (eventIntent === "date") {
      return {
        answer: event.date || (tamil ? "இந்த நிகழ்ச்சியின் தேதி குறிப்பிடப்படவில்லை." : "The event date is not listed."),
        events: [],
      };
    }
    if (eventIntent === "time") {
      return {
        answer: event.time || (tamil ? "இந்த நிகழ்ச்சியின் நேரம் குறிப்பிடப்படவில்லை." : "The event time is not listed."),
        events: [],
      };
    }
    if (eventIntent === "location") {
      const location = /\bvenue\b/.test(normalized)
        ? event.venue || event.location
        : event.location || event.venue;
      return {
        answer: location || (tamil ? "இந்த நிகழ்ச்சியின் இடம் குறிப்பிடப்படவில்லை." : "The event location is not listed."),
        events: [],
      };
    }
    if (eventIntent === "category") {
      return {
        answer: event.category || (tamil ? "இந்த நிகழ்ச்சியின் வகை குறிப்பிடப்படவில்லை." : "The event category is not listed."),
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
                : event.status,
        events: [],
      };
    }
    if (eventIntent === "description") {
      return {
        answer: event.description || (tamil ? "இந்த நிகழ்ச்சிக்கான விளக்கம் இல்லை." : "No description is listed for this event."),
        events: [],
      };
    }
    if (eventIntent === "countdown") {
      return {
        answer: formatCountdownDays(event, now, timeZone),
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
    const unmatchedNameTokens = getTokens(message);
    return {
      answer:
        unmatchedNameTokens.length > 0
          ? tamil
            ? "அந்தப் பெயரில் நிகழ்ச்சி கிடைக்கவில்லை. பெயரைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்."
            : "I couldn't find that event in Eventora. Please check the event name and try again."
          : tamil
            ? "எந்த நிகழ்ச்சியைப் பற்றி கேட்கிறீர்கள்? அதன் பெயரைச் சொல்லுங்கள்."
            : "Which event do you mean? Please share its name so I can look it up.",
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

  return {
    answer: tamil
      ? "Eventora நிகழ்ச்சிகள், tickets மற்றும் உங்கள் account பயன்பாட்டில் உதவ முடியும். என்ன தேடுகிறீர்கள்?"
      : "I can help with Eventora events, tickets, and account tasks. What would you like to find?",
    events: [],
  };
}

module.exports = {
  getRequestedDateRange,
  rankEventNameMatches,
  resolveChatbotResponse,
  selectEventList,
};
