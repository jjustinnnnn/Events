const CSV_PATH = 'Events_Database.csv';
const els = {
  search: document.getElementById('searchInput'),
  total: document.getElementById('totalCount'),
  results: document.getElementById('results'),
  resultsCount: document.getElementById('resultsCount'),
  resultsHeading: document.getElementById('resultsHeading'),
  dayFeature: document.getElementById('dayFeature'),
  weekFeature: document.getElementById('weekFeature'),
  upcomingFeature: document.getElementById('upcomingFeature'),
  artistMessage: document.getElementById('artistMessage'),
  topArtistsList: document.getElementById('topArtistsList'),
  topVenuesList: document.getElementById('topVenuesList'),
  highlightsPanel: document.getElementById('highlightsPanel'),
  eventsPanel: document.getElementById('eventsPanel'),
  toggleHighlights: document.getElementById('toggleHighlights'),
  toggleEvents: document.getElementById('toggleEvents'),
  toggleTrack: document.getElementById('toggleTrack'),
  timelineCanvas: document.getElementById('timelineCanvas')
};

let rows = [];
let sortOrder = 'newest';
let timelineData = {}; // { year: count }
let featurePageState = {
  day: 0,
  week: 0,
  upcoming: 0
};

const PAGE_SIZE = 5;

const norm = v => (v ?? '').toString().trim();
const lower = v => norm(v).toLowerCase();

function parseFlexibleDate(v) {
  const s = norm(v);
  if (!s) return null;

  const digits = s.replace(/\D/g, '');
  if (digits.length === 8) {
    const mm = digits.slice(0, 2);
    const dd = digits.slice(2, 4);
    const yyyy = digits.slice(4);

    let d = new Date(`${yyyy}-${mm}-${dd}T00:00:00`);
    if (!Number.isNaN(d.getTime())) return d;

    d = new Date(`${yyyy}-${dd}-${mm}T00:00:00`);
    if (!Number.isNaN(d.getTime())) return d;
  }

  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function startOfToday() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function isPastOrToday(v) {
  const d = parseFlexibleDate(v);
  if (!d) return false;
  return startOfDay(d).getTime() <= startOfToday().getTime();
}

function getWeekOfYear(date) {
  const d = startOfDay(date);
  const yearStart = new Date(d.getFullYear(), 0, 1);
  return Math.ceil((((d - yearStart) / 86400000) + yearStart.getDay() + 1) / 7);
}

const yearOf = r => {
  const d = parseFlexibleDate(r.Date);
  return d ? String(d.getFullYear()) : '';
};

const displayDate = v => {
  const d = parseFlexibleDate(v);
  if (Number.isNaN(d?.getTime?.())) return norm(v);
  if (!d) return norm(v);

  return d.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  });
};

function escapeHtml(str) {
  return norm(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getFiltered() {
  const q = lower(els.search.value);

  return rows.filter(r => {
    if (!isPastOrToday(r.Date)) return false;
    if (!q) return true;

    const blob = [
      r.Date, r.Artist, r.Venue, r.Note, r.Setlist, r.Festival, r.Type
    ].map(lower).join(' | ');

    return blob.includes(q);
  });
}

// When a search query matches rows that are predominantly one artist,
// collapse them into a single artist card showing the timeline.
// When the query matches a venue, collapse into a single venue card.
// Non-artist/venue matches stay as individual cards.
function getDisplayRows(filtered, query) {
  if (!query) return { rows: filtered, dedupedArtists: new Set(), dedupedVenues: new Set() };

  const byArtist = {};
  filtered.forEach(r => {
    const a = norm(r.Artist);
    if (!byArtist[a]) byArtist[a] = [];
    byArtist[a].push(r);
  });

  // Check if query is primarily a venue match
  const venueMatches = filtered.filter(r => lower(r.Venue).includes(query) && !norm(r.Festival));
  const byVenue = {};
  venueMatches.forEach(r => {
    const v = norm(r.Venue);
    if (!byVenue[v]) byVenue[v] = [];
    byVenue[v].push(r);
  });

  const dedupedArtists = new Set();
  const dedupedVenues = new Set();
  const displayRows = [];
  const seen = new Set();

  // First pass — artist dedup
  filtered.forEach(r => {
    const a = norm(r.Artist);
    const artistRows = byArtist[a];

    if (lower(r.Artist).includes(query) && artistRows.length > 1) {
      if (!seen.has(a)) {
        seen.add(a);
        dedupedArtists.add(a);
        const sorted = [...artistRows].sort(
          (x, y) => (parseFlexibleDate(y.Date)?.getTime() || 0) - (parseFlexibleDate(x.Date)?.getTime() || 0)
        );
        displayRows.push(sorted[0]);
      }
    } else {
      const key = a + '|' + norm(r.Date);
      if (!seen.has(key)) {
        seen.add(key);
        displayRows.push(r);
      }
    }
  });

  // Second pass — if no artist dedup happened and venue matches exist, replace with venue cards
  if (dedupedArtists.size === 0 && Object.keys(byVenue).length > 0) {
    displayRows.length = 0;
    Object.entries(byVenue).forEach(([venueKey, venueRows]) => {
      dedupedVenues.add(venueKey);
      // Use most recent row as representative, attach all rows
      const sorted = [...venueRows].sort(
        (x, y) => (parseFlexibleDate(y.Date)?.getTime() || 0) - (parseFlexibleDate(x.Date)?.getTime() || 0)
      );
      const rep = { ...sorted[0], _venueRows: venueRows };
      displayRows.push(rep);
    });
  }

  return { rows: displayRows, dedupedArtists, dedupedVenues };
}

function exactArtistCount(artist) {
  const target = norm(artist);
  return rows.filter(r => norm(r.Artist) === target && isPastOrToday(r.Date)).length;
}

function venueTimelineHtml(venueRows) {
  // Group by date, sort newest first
  const byDate = {};
  venueRows.forEach(r => {
    const key = norm(r.Date);
    if (!byDate[key]) byDate[key] = { Date: r.Date, artists: [] };
    byDate[key].artists.push(norm(r.Artist));
  });

  const visits = Object.values(byDate).sort(
    (a, b) => (parseFlexibleDate(b.Date)?.getTime() || 0) - (parseFlexibleDate(a.Date)?.getTime() || 0)
  );

  const items = visits.map((v, i) => {
    const isLast = i === visits.length - 1;
    const artistLine = v.artists.map(escapeHtml).join(' · ');
    return `
      <div class="tl-item${isLast ? ' tl-item--last' : ''}">
        <div class="tl-dot"></div>
        <div class="tl-body">
          <span class="tl-date">${escapeHtml(displayDate(v.Date))}</span>
          <span class="tl-venue">${artistLine}</span>
        </div>
      </div>`;
  }).join('');

  return `
    <div class="tl-header">Visit history</div>
    <ul class="tl-list">${items}</ul>
  `;
}

function venueCardHtml(r, index) {
  const detailsId = `details-${index}`;
  const venueRows = r._venueRows || [r];
  const venueName = norm(r.Venue);

  // Unique visit days
  const uniqueDays = [...new Set(venueRows.map(v => norm(v.Date)))];
  const visitCount = uniqueDays.length;

  // Unique artists
  const uniqueArtists = new Set(venueRows.map(v => norm(v.Artist))).size;

  // Date range
  const dates = venueRows
    .map(v => parseFlexibleDate(v.Date))
    .filter(Boolean)
    .sort((a, b) => a - b);
  const firstDate = dates[0];
  const lastDate = dates[dates.length - 1];
  const fmt = d => d ? d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : '';
  const dateRange = firstDate && lastDate ? `${fmt(firstDate)} – ${fmt(lastDate)}` : '';

  const timeline = venueTimelineHtml(venueRows);

  return `
    <article class="card" data-venue="${escapeHtml(venueName)}">
      <div class="card-header">
        <div class="card-main">
          <div class="card-date">${visitCount} visit${visitCount !== 1 ? 's' : ''} · ${escapeHtml(dateRange)}</div>
          <h3>${escapeHtml(r.Venue)}</h3>
          <p>${uniqueArtists} artist${uniqueArtists !== 1 ? 's' : ''}</p>
        </div>
        <div class="card-controls">
          <button
            type="button"
            class="ctrl-btn"
            aria-expanded="false"
            aria-controls="${detailsId}"
            aria-label="Show visit history for ${escapeHtml(r.Venue)}"
          >⌄</button>
        </div>
      </div>
      <div class="details-panel" id="${detailsId}" hidden>
        <div class="details-content">
          ${timeline}
        </div>
      </div>
    </article>
  `;
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function isMilestone(n) {
  return n >= 10 && n % 5 === 0;
}

function nthTimeSeeing(artist, dateVal) {
  const target = norm(artist);
  const thisDate = parseFlexibleDate(dateVal)?.getTime();
  if (!thisDate) return null;
  const past = rows
    .filter(r => norm(r.Artist) === target && isPastOrToday(r.Date))
    .sort((a, b) => (parseFlexibleDate(a.Date)?.getTime() || 0) - (parseFlexibleDate(b.Date)?.getTime() || 0));
  const idx = past.findIndex(r => parseFlexibleDate(r.Date)?.getTime() === thisDate);
  return idx === -1 ? null : idx + 1;
}

function artistTimelineHtml(artist) {
  const past = rows
    .filter(r => {
      if (norm(r.Artist) !== norm(artist)) return false;
      const d = parseFlexibleDate(r.Date);
      return d && startOfDay(d).getTime() < startOfToday().getTime();
    })
    .sort((a, b) => (parseFlexibleDate(a.Date)?.getTime() || 0) - (parseFlexibleDate(b.Date)?.getTime() || 0));

  const upcoming = rows
    .filter(r => {
      if (norm(r.Artist) !== norm(artist)) return false;
      const d = parseFlexibleDate(r.Date);
      return d && startOfDay(d).getTime() >= startOfToday().getTime();
    })
    .sort((a, b) => (parseFlexibleDate(a.Date)?.getTime() || 0) - (parseFlexibleDate(b.Date)?.getTime() || 0));

  const allShows = [...past, ...upcoming];
  if (!allShows.length) return '';

  const today = startOfToday();

  const items = allShows.map((show, i) => {
    const d = parseFlexibleDate(show.Date);
    const showDay = d ? startOfDay(d).getTime() : null;
    const isToday = showDay === today.getTime();
    const isUpcoming = showDay !== null && showDay >= today.getTime();
    const isLast = i === allShows.length - 1;
    const setlistLink = norm(show.Setlist)
      ? ` · <a href="${escapeHtml(show.Setlist)}" target="_blank" rel="noreferrer">Setlist</a>`
      : '';
    const festivalTag = norm(show.Festival)
      ? ` <span class="tl-festival">${escapeHtml(show.Festival)}</span>`
      : '';

    let countdownTag = '';
    if (isToday) {
      countdownTag = `<span class="tl-countdown">TODAY</span>`;
    } else if (isUpcoming) {
      const daysAway = d ? Math.round((startOfDay(d).getTime() - today.getTime()) / 86400000) : 0;
      countdownTag = `<span class="tl-countdown">${escapeHtml(countdownText(daysAway))}</span>`;
    }

    return `
      <li class="tl-item${isLast ? ' tl-item--last' : ''}${isUpcoming ? ' tl-item--upcoming' : ''}">
        <div class="tl-dot${isUpcoming ? ' tl-dot--upcoming' : ''}"></div>
        <div class="tl-body">
          <span class="tl-date">${escapeHtml(displayDate(show.Date))}${countdownTag}${festivalTag}</span>
          <span class="tl-venue">${escapeHtml(show.Venue)}${setlistLink}</span>
        </div>
      </li>`;
  }).join('');

  const seenCount = past.length;
  const upcomingCount = upcoming.length;
  const todayCount = upcoming.filter(r => {
    const d = parseFlexibleDate(r.Date);
    return d && startOfDay(d).getTime() === today.getTime();
  }).length;

  let headerText;
  if (seenCount === 0) {
    headerText = todayCount > 0
      ? 'Show today'
      : `${upcomingCount} upcoming show${upcomingCount !== 1 ? 's' : ''}`;
  } else {
    const suffix = todayCount > 0
      ? ' · Show today'
      : upcomingCount > 0 ? ` · ${upcomingCount} upcoming` : '';
    headerText = `Seen ${seenCount} time${seenCount !== 1 ? 's' : ''}${suffix}`;
  }

  return `
    <div class="tl-header">${headerText}</div>
    <ul class="tl-list">${items}</ul>
  `;
}

function cardHtml(r, index, isDeduped = false) {
  const detailsId = `details-${index}`;
  const pillId = `pill-${index}`;
  const setlist = norm(r.Setlist)
    ? `<a href="${escapeHtml(r.Setlist)}" target="_blank" rel="noreferrer">Setlist.fm</a>`
    : '';
  const note = norm(r.Note) ? `<p>${escapeHtml(r.Note)}</p>` : '';
  const timeline = artistTimelineHtml(r.Artist);
  const showCount = exactArtistCount(r.Artist);

  // Nth label — hidden by default, revealed when timeline expands
  let nthLabel = '';
  if (!isDeduped) {
    const nth = nthTimeSeeing(r.Artist, r.Date);
    if (nth !== null) {
      const label = `${ordinal(nth)} show`;
      if (isMilestone(nth)) {
        nthLabel = `<span class="milestone-pill" id="${pillId}">${escapeHtml(label)}</span>`;
      } else {
        nthLabel = `<span class="nth-pill" id="${pillId}">${escapeHtml(label)}</span>`;
      }
    }
  }

  // Deduped artist card
  const headerContent = isDeduped
    ? `<div class="card-date">most recently ${escapeHtml(displayDate(r.Date))}</div>
       <h3>${escapeHtml(r.Artist)}</h3>
       <p>${escapeHtml(r.Venue)}</p>`
    : `<div class="card-date">${escapeHtml(displayDate(r.Date))}</div>
       <h3>${escapeHtml(r.Artist)}</h3>
       <p>${escapeHtml(r.Venue)}</p>
       ${note}
       ${setlist ? `<div class="meta-line">${setlist}</div>` : ''}`;

  return `
    <article class="card" data-artist="${escapeHtml(r.Artist)}">
      <div class="card-header">
        <div class="card-main">
          ${headerContent}
        </div>
        <div class="card-controls">
          <button
            type="button"
            class="ctrl-btn"
            aria-expanded="false"
            aria-controls="${detailsId}"
            aria-label="Show timeline for ${escapeHtml(r.Artist)}"
          >⌄</button>
          ${nthLabel ? `<div class="nth-slot">${nthLabel}</div>` : ''}
        </div>
      </div>
      <div class="details-panel" id="${detailsId}" hidden>
        <div class="details-content">
          ${timeline}
        </div>
      </div>
    </article>
  `;
}

function sortRows(filtered) {
  const copy = [...filtered];
  if (sortOrder === 'newest') {
    return copy.sort((a, b) => (parseFlexibleDate(b.Date)?.getTime() || 0) - (parseFlexibleDate(a.Date)?.getTime() || 0));
  }
  if (sortOrder === 'oldest') {
    return copy.sort((a, b) => (parseFlexibleDate(a.Date)?.getTime() || 0) - (parseFlexibleDate(b.Date)?.getTime() || 0));
  }
  if (sortOrder === 'az') {
    return copy.sort((a, b) => norm(a.Artist).localeCompare(norm(b.Artist)));
  }
  return copy;
}

function render() {
  const filtered = getFiltered();
  const sorted = sortRows(filtered);
  const query = lower(els.search.value);
  const { rows: displayRows, dedupedArtists, dedupedVenues } = getDisplayRows(sorted, query);

  els.results.innerHTML = displayRows.length
    ? displayRows.map((r, i) => {
        if (dedupedVenues.has(norm(r.Venue))) return venueCardHtml(r, i);
        return cardHtml(r, i, dedupedArtists.has(norm(r.Artist)));
      }).join('')
    : '<div class="empty">No events matched your search.</div>';

  els.resultsCount.textContent = query ? `${filtered.length} found` : '';
  els.resultsHeading.textContent = query ? 'Filtered events' : 'All events';
  bindDisclosureButtons();
}

function updateArtistMessage() {
  const query = lower(els.search.value);

  if (!query) {
    els.artistMessage.innerHTML = '';
    return;
  }

  const past = rows.filter(r => isPastOrToday(r.Date));

  // ── Artist match (priority) ──────────────────────
  const artistMatches = past.filter(r => lower(r.Artist).includes(query));
  if (artistMatches.length) {
    artistMatches.sort((a, b) =>
      (parseFlexibleDate(a.Date)?.getTime() || 0) - (parseFlexibleDate(b.Date)?.getTime() || 0)
    );
    const first = artistMatches[0];
    const last = artistMatches[artistMatches.length - 1];
    const count = artistMatches.length;
    const firstDate = parseFlexibleDate(first.Date);
    const lastDate = parseFlexibleDate(last.Date);
    const fmt = d => d ? d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : '';

    // Seen once: first and last are the same show, so just state it
    if (count === 1) {
      els.artistMessage.innerHTML =
        `<strong>You've seen ${escapeHtml(last.Artist)} 1 time</strong> at ${escapeHtml(last.Venue)} on ${escapeHtml(displayDate(last.Date))}`;
      return;
    }

    els.artistMessage.innerHTML =
      `<strong>You've seen ${escapeHtml(last.Artist)} ${count} time${count !== 1 ? 's' : ''}</strong> · last time at ${escapeHtml(last.Venue)}, ${fmt(lastDate)} · first time at ${escapeHtml(first.Venue)}, ${fmt(firstDate)}`;
    return;
  }

  // ── Venue match ──────────────────────────────────
  const venueMatches = past.filter(r => lower(r.Venue).includes(query) && !norm(r.Festival));
  if (venueMatches.length) {
    const uniqueDays = new Set(venueMatches.map(r => norm(r.Venue) + '|' + norm(r.Date)));
    const count = uniqueDays.size;
    const venueName = venueMatches[0].Venue;
    els.artistMessage.innerHTML =
      `<strong>You've been to ${escapeHtml(venueName)} ${count} time${count !== 1 ? 's' : ''}.</strong>`;
    return;
  }

  // ── No match ─────────────────────────────────────
  els.artistMessage.innerHTML = `<strong>Doesn't look like that's in your archive yet.</strong>`;
}

function yearsAgoLabel(dateVal) {
  const d = parseFlexibleDate(dateVal);
  if (!d) return '';
  const diff = new Date().getFullYear() - d.getFullYear();
  if (diff <= 0) return '';
  return diff === 1 ? '1 year ago' : `${diff} years ago`;
}

function groupFeatureItems(items) {
  const groups = [];
  const seen = {};
  items.forEach(r => {
    const key = norm(r.Date) + '|' + norm(r.Venue);
    if (seen[key] !== undefined) {
      groups[seen[key]].artists.push(norm(r.Artist));
    } else {
      seen[key] = groups.length;
      groups.push({
        Date: r.Date,
        Venue: r.Venue,
        Festival: r.Festival,
        artists: [norm(r.Artist)]
      });
    }
  });
  return groups;
}

function formatArtistList(artists, isFestival) {
  if (artists.length === 1) return escapeHtml(artists[0]);
  if (isFestival) return artists.map(escapeHtml).join(', ');
  if (artists.length === 2) return `${escapeHtml(artists[0])} and ${escapeHtml(artists[1])}`;
  return artists.slice(0, -1).map(escapeHtml).join(', ') + ', and ' + escapeHtml(artists[artists.length - 1]);
}

function featureCard(group) {
  const ago = yearsAgoLabel(group.Date);
  const isFestival = !!norm(group.Festival);
  const festivalBadge = isFestival
    ? `<span class="ago-badge">${escapeHtml(group.Festival)}</span>`
    : '';
  const artistLine = formatArtistList(group.artists, isFestival);

  return `
    <div class="small feature-row">
      <div class="feature-text">
        <div class="feature-top-line">
          ${escapeHtml(displayDate(group.Date))}
          ${ago ? `<span class="ago-badge">${escapeHtml(ago)}</span>` : ''}
          ${festivalBadge}
        </div>
        <div class="feature-artist-name">${artistLine}</div>
        <div class="feature-venue">${escapeHtml(group.Venue)}</div>
      </div>
    </div>
  `;
}

function countdownText(daysAway) {
  if (daysAway === 0) return 'Today';
  if (daysAway === 1) return 'Tomorrow';
  if (daysAway < 14) return `${daysAway} days away`;
  if (daysAway < 60) {
    const weeks = Math.round(daysAway / 7);
    return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} away`;
  }
  if (daysAway < 365) {
    const months = Math.round(daysAway / 30.44);
    return `${months} ${months === 1 ? 'month' : 'months'} away`;
  }
  const years = (daysAway / 365.25).toFixed(1).replace(/\.0$/, '');
  return `${years} ${parseFloat(years) === 1 ? 'year' : 'years'} away`;
}

function groupUpcoming(items) {
  const groups = [];
  const seen = {};
  items.forEach(r => {
    const key = norm(r.Date) + '|' + norm(r.Venue);
    if (seen[key] !== undefined) {
      groups[seen[key]].artistRows.push(r);
    } else {
      seen[key] = groups.length;
      groups.push({
        _date: r._date,
        Date: r.Date,
        Venue: r.Venue,
        Festival: r.Festival,
        artistRows: [r]
      });
    }
  });
  return groups;
}

function upcomingFeatureCard(group) {
  const today = startOfToday();
  const showDay = startOfDay(group._date);
  const daysAway = Math.round((showDay.getTime() - today.getTime()) / 86400000);
  const badge = countdownText(daysAway);
  const isFestival = !!norm(group.Festival);
  const festivalBadge = isFestival
    ? `<span class="ago-badge">${escapeHtml(group.Festival)}</span>`
    : '';

  const artistLines = group.artistRows.map(r => {
    const allShows = rows
      .filter(x => norm(x.Artist) === norm(r.Artist))
      .sort((a, b) => (parseFlexibleDate(a.Date)?.getTime() || 0) - (parseFlexibleDate(b.Date)?.getTime() || 0));
    const pastCount = allShows.filter(x => {
      const d = parseFlexibleDate(x.Date);
      return d && startOfDay(d).getTime() < today.getTime();
    }).length;
    const showNum = pastCount + 1;
    const showLabel = `show no. ${showNum}`;

    return `
      <div class="feature-artist-line">
        <span class="feature-artist-name">${escapeHtml(norm(r.Artist))}</span>
        <span class="upcoming-show-num">${escapeHtml(showLabel)}</span>
      </div>`;
  }).join('');

  return `
    <div class="small feature-row upcoming-row">
      <div class="feature-text">
        <div class="feature-top-line">
          ${escapeHtml(displayDate(group.Date))}
          <span class="countdown-badge">${escapeHtml(badge)}</span>
          ${festivalBadge}
        </div>
        ${artistLines}
        <div class="feature-venue">${escapeHtml(group.Venue)}</div>
      </div>
    </div>
  `;
}

function renderPagedFeatureUpcoming(el, items) {
  const grouped = groupUpcoming(items);
  const pages = getFeaturePages(grouped);
  const pageIndex = featurePageState['upcoming'] || 0;
  const visible = pages[pageIndex] || [];
  const hasPrevious = pageIndex > 0;
  const btnText = hasPrevious ? 'Show less' : 'See more';

  el.innerHTML = `
    <div class="feature-page">
      ${visible.length
        ? visible.map(upcomingFeatureCard).join('')
        : `<div class="empty">No upcoming events found.</div>`}
    </div>
    ${pages.length > 1 ? `<div class="feature-actions"><button type="button" class="see-more-btn" data-feature="upcoming" data-action="${hasPrevious ? 'less' : 'more'}">${btnText}</button></div>` : ''}
  `;
}

function getFeaturePages(items) {
  const pages = [];
  for (let i = 0; i < items.length; i += PAGE_SIZE) {
    pages.push(items.slice(i, i + PAGE_SIZE));
  }
  return pages;
}

function renderPagedFeature(el, items, key, emptyText) {
  const grouped = groupFeatureItems(items);
  const pages = getFeaturePages(grouped);
  const pageIndex = featurePageState[key] || 0;
  const visible = pages[pageIndex] || [];
  const hasPrevious = pageIndex > 0;
  const btnText = hasPrevious ? 'Show less' : 'See more';

  el.innerHTML = `
    <div class="feature-page">
      ${visible.length ? visible.map(featureCard).join('') : `<div class="empty">${emptyText}</div>`}
    </div>
    ${pages.length > 1 ? `<div class="feature-actions"><button type="button" class="see-more-btn" data-feature="${key}" data-action="${hasPrevious ? 'less' : 'more'}">${btnText}</button></div>` : ''}
  `;
}

function buildFeatures() {
  const now = new Date();
  const today = startOfToday();
  const todayMonth = now.getMonth();
  const todayDay = now.getDate();
  const todayWeek = getWeekOfYear(now);
  const currentYear = now.getFullYear();

  const dayMatches = rows
    .filter(r => {
      const d = parseFlexibleDate(r.Date);
      return (
        d &&
        d.getFullYear() !== currentYear &&
        startOfDay(d).getTime() <= today.getTime() &&
        d.getMonth() === todayMonth &&
        d.getDate() === todayDay
      );
    })
    .sort((a, b) => (parseFlexibleDate(b.Date)?.getTime() || 0) - (parseFlexibleDate(a.Date)?.getTime() || 0));

  const weekMatches = rows
    .filter(r => {
      const d = parseFlexibleDate(r.Date);
      return (
        d &&
        d.getFullYear() !== currentYear &&
        startOfDay(d).getTime() <= today.getTime() &&
        getWeekOfYear(d) === todayWeek
      );
    })
    .sort((a, b) => (parseFlexibleDate(b.Date)?.getTime() || 0) - (parseFlexibleDate(a.Date)?.getTime() || 0));

  const upcomingMatches = rows
    .map(r => ({ ...r, _date: parseFlexibleDate(r.Date) }))
    .filter(r => r._date && startOfDay(r._date).getTime() >= today.getTime())
    .sort((a, b) => a._date - b._date);

  renderPagedFeature(els.dayFeature, dayMatches, 'day', 'No shows on this date — yet. Go make a memory.');
  renderPagedFeature(els.weekFeature, weekMatches, 'week', 'A quiet week historically. Time to fix that.');
  renderPagedFeatureUpcoming(els.upcomingFeature, upcomingMatches);
  bindFeatureButtons();

  // If no day matches, default to the week tab
  if (dayMatches.length === 0 && weekMatches.length > 0) {
    switchTab(1);
  }
}

function drawTimeline() {
  const canvas = els.timelineCanvas;
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const cssWidth = canvas.offsetWidth;
  if (!cssWidth) return; // panel hidden — redrawn when Memories is shown
  const cssHeight = 96;
  canvas.width = cssWidth * dpr;
  canvas.height = cssHeight * dpr;
  canvas.style.height = cssHeight + 'px';

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const years = Object.keys(timelineData).map(Number).sort((a, b) => a - b);
  if (!years.length) return;
  const counts = years.map(y => timelineData[y]);
  const max = Math.max(...counts);
  const peakIdx = counts.indexOf(max);
  const n = years.length;

  const topPad = 16;      // headroom for count labels
  const barAreaH = 56;
  const baseY = topPad + barAreaH;
  const gap = 3;
  const barW = Math.max(2, (cssWidth - (n - 1) * gap) / n);
  const radius = Math.min(barW / 2, 3);
  const cx = i => i * (barW + gap) + barW / 2;

  // Bars — the peak year is drawn at full strength
  ctx.fillStyle = '#4353ff';
  years.forEach((yr, i) => {
    const barH = Math.max(3, Math.round((counts[i] / max) * barAreaH));
    ctx.globalAlpha = i === peakIdx ? 1 : 0.3;
    ctx.beginPath();
    ctx.roundRect(i * (barW + gap), baseY - barH, barW, barH, radius);
    ctx.fill();
  });
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';

  // Draws a label unless it would collide with one already drawn
  const drawn = [];
  const fits = (x, w, pad) => drawn.every(d => x - w / 2 > d.right + pad || x + w / 2 < d.left - pad);
  const place = (text, x, y, font, color, pad) => {
    ctx.font = font;
    const w = ctx.measureText(text).width;
    x = Math.min(Math.max(x, w / 2), cssWidth - w / 2); // keep the label inside the canvas
    if (!fits(x, w, pad)) return;
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    drawn.push({ left: x - w / 2, right: x + w / 2 });
  };

  // Count labels (above bars): peak first, then any others that fit
  const countY = i => baseY - Math.max(3, Math.round((counts[i] / max) * barAreaH)) - 4;
  place(String(counts[peakIdx]), cx(peakIdx), countY(peakIdx), 'bold 10px system-ui', '#4353ff', 2);
  counts.forEach((c, i) => {
    if (i === peakIdx) return;
    place(String(c), cx(i), countY(i), '10px system-ui', '#667085', 2);
  });

  // Year labels (below bars): peak year first, then first / last / every 3rd
  drawn.length = 0;
  const yearY = baseY + 14;
  place(String(years[peakIdx]), cx(peakIdx), yearY, 'bold 10px system-ui', '#4353ff', 4);
  years.forEach((yr, i) => {
    if (i === peakIdx) return;
    if (!(i === 0 || i === n - 1 || yr % 3 === 0)) return;
    place(String(yr), cx(i), yearY, '10px system-ui', '#667085', 4);
  });
}

/* ── Venue and artist name cleanup ──
   The same place is often typed several ways (Barclays Center / Barclay's Center /
   The Barclay's Center). Those are merged here, once, right after the CSV loads, so
   search, Top 10, the hero count and venue cards all agree.
   Automatic: case, straight vs curly apostrophes, a leading "The", "Summer Stage".
   VENUE_ALIASES covers the judgment calls: left side is the cleaned-up variant,
   right side is the venue it should count as. Delete a line to stop a merge. */
const VENUE_ALIASES = {
  'barclays': 'barclays center',
  'red rocks': 'red rocks amphitheater',
  'rough trade': 'rough trade nyc',
  'blue note': 'blue note jazz club',
  'summerstage': 'central park summerstage',
  'summerstage in central park': 'central park summerstage',
  // typos and short forms
  'le possion rouge': 'le poisson rouge',
  'lpr': 'le poisson rouge',
  'music hall of williasmburg': 'music hall of williamsburg',
  'babys alright': 'babys all right',
  'msg': 'madison square garden',
  'fourm': 'forum',
  'giants staidum': 'giants stadium',
  'asbury park convention center': 'asbury park convention hall',
  'kings theater': 'kings theatre',
  'theater at the garden': 'theater at madison square garden',
};

// Proper display name for a merged venue (used when the most common spelling isn't the right one)
const VENUE_DISPLAY = {
  'le poisson rouge': 'Le Poisson Rouge',
  'music hall of williamsburg': 'Music Hall of Williamsburg',
  'babys all right': "Baby's All Right",
  'madison square garden': 'Madison Square Garden',
  'forum': 'The Forum',
  'giants stadium': 'Giants Stadium',
  'asbury park convention hall': 'Asbury Park Convention Hall',
  'kings theatre': 'Kings Theatre',
  'theater at madison square garden': 'The Theater at Madison Square Garden',
};

function venueKey(name) {
  const k = norm(name)
    .toLowerCase()
    .replace(/[’‘`']/g, '')
    .replace(/^the\s+/, '')
    .replace(/summer\s+stage/g, 'summerstage')
    .replace(/\s+/g, ' ')
    .trim();
  return VENUE_ALIASES[k] || k;
}

// Rewrites list[field] so every spelling of the same name becomes the one used most often
function canonicalizeField(list, field, keyFn, display = {}) {
  const spellings = {};
  list.forEach(r => {
    const v = norm(r[field]);
    if (!v) return;
    const k = keyFn(v);
    spellings[k] = spellings[k] || {};
    spellings[k][v] = (spellings[k][v] || 0) + 1;
  });
  const canonical = {};
  Object.entries(spellings).forEach(([k, counts]) => {
    canonical[k] = Object.entries(counts).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0];
    if (display[k]) canonical[k] = display[k];
  });
  list.forEach(r => {
    const v = norm(r[field]);
    if (v) r[field] = canonical[keyFn(v)];
  });
}

// Artists: ignore case, punctuation and a leading "The" (Lights / LIGHTS, Blink-182 / Blink 182)
const artistKey = name => norm(name).toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '');

function normalizeVenues(list) { canonicalizeField(list, 'Venue', venueKey, VENUE_DISPLAY); }
function normalizeArtists(list) { canonicalizeField(list, 'Artist', artistKey); }

/* ── Year in Review ──
   Shown on Memories in December (this year) and January (last year).
   Add ?review=2025 to the address to preview any year. */
function buildYearReview() {
  const panel = document.getElementById('reviewPanel');
  if (!panel) return;

  const now = new Date();
  const forced = parseInt(new URLSearchParams(location.search).get('review'), 10);
  const year = Number.isInteger(forced) ? forced
    : now.getMonth() === 11 ? now.getFullYear()
    : now.getMonth() === 0 ? now.getFullYear() - 1
    : 0;
  if (!year) return;

  const yearOfRow = r => parseFlexibleDate(r.Date).getFullYear();
  const dateOfRow = r => parseFlexibleDate(r.Date).getTime();
  const past = rows.filter(r => isPastOrToday(r.Date));
  const inYear = past.filter(r => yearOfRow(r) === year).sort((a, b) => dateOfRow(a) - dateOfRow(b));
  if (!inYear.length) return;
  const before = past.filter(r => yearOfRow(r) < year);
  const prevCount = past.filter(r => yearOfRow(r) === year - 1).length;

  const shortDate = r => parseFlexibleDate(r.Date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const place = r => norm(r.Festival) || norm(r.Venue);

  // Headline numbers
  const artistCount = new Set(inYear.map(r => norm(r.Artist))).size;
  const venueCount = new Set(inYear.filter(r => !norm(r.Festival) && norm(r.Venue)).map(r => norm(r.Venue))).size;
  const diff = prevCount ? inYear.length - prevCount : null;
  const deltaText = diff === null ? ''
    : diff === 0 ? `same as ${year - 1}`
    : `${diff > 0 ? '+' : '\u2212'}${Math.abs(diff)} vs ${year - 1}`;

  // Shows per month
  const byMonth = Array(12).fill(0);
  inYear.forEach(r => byMonth[parseFlexibleDate(r.Date).getMonth()]++);
  const maxMonth = Math.max(...byMonth);
  const peakMonth = byMonth.indexOf(maxMonth);
  const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const bars = byMonth.map((n, i) => {
    const h = n ? Math.max(4, Math.round((n / maxMonth) * 56)) : 3;
    return `<div class="review-bar-col${i === peakMonth ? ' peak' : ''}" title="${monthNames[i]}: ${n}">
      <div class="review-bar-count">${n || ''}</div><div class="review-bar" style="height:${h}px"></div></div>`;
  }).join('');
  const letters = 'JFMAMJJASOND'.split('').map((l, i) => `<span class="${i === peakMonth ? 'peak' : ''}">${l}</span>`).join('');

  // Most visited venue (by nights, festivals left out)
  const nightsByVenue = {};
  inYear.filter(r => !norm(r.Festival) && norm(r.Venue)).forEach(r => {
    const v = norm(r.Venue);
    nightsByVenue[v] = nightsByVenue[v] || {};
    (nightsByVenue[v][r.Date] = nightsByVenue[v][r.Date] || []).push(norm(r.Artist));
  });
  const venueNights = Object.entries(nightsByVenue).map(([v, nights]) => [v, Object.keys(nights).length]);
  const maxNights = Math.max(0, ...venueNights.map(([, n]) => n));
  const topVenues = venueNights.filter(([, n]) => n === maxNights).map(([v]) => v).sort((a, b) => a.localeCompare(b));
  const nightItems = venue => Object.entries(nightsByVenue[venue])
    .sort((a, b) => parseFlexibleDate(a[0]) - parseFlexibleDate(b[0]))
    .map(([date, artists]) => `<li><span class="review-li-main">${escapeHtml(shortDate({ Date: date }))}</span>
      <span class="review-li-sub">${formatArtistList(artists, false)}</span></li>`).join('');
  let venueRow = '';
  if (topVenues.length && maxNights > 1) {
    if (topVenues.length === 1) {
      const venue = topVenues[0];
      venueRow = reviewRow('reviewVenueDetail', 'Most visited', escapeHtml(venue), `${maxNights} nights`,
        `Show the ${maxNights} nights at ${venue}`, `<ul class="review-list">${nightItems(venue)}</ul>`);
    } else {
      // A tie: say so, and list every venue that reached the top count
      const detail = topVenues.map(v => `<div class="review-detail-title">${escapeHtml(v)}</div><ul class="review-list">${nightItems(v)}</ul>`).join('');
      venueRow = reviewRow('reviewVenueDetail', 'Most visited', `${topVenues.length} venues`, `\u00b7 ${maxNights} nights each`,
        `Show the ${topVenues.length} venues tied at ${maxNights} nights`, detail);
    }
  }

  // New to you: artists and venues not seen before this year
  const seenArtists = new Set(before.map(r => norm(r.Artist)));
  const seenVenues = new Set(before.map(r => norm(r.Venue)).filter(Boolean));
  const newArtists = [];
  const newVenues = [];
  inYear.forEach(r => {
    const a = norm(r.Artist);
    if (!seenArtists.has(a)) { seenArtists.add(a); newArtists.push(r); }
    const v = norm(r.Venue);
    if (v && !norm(r.Festival) && !seenVenues.has(v)) { seenVenues.add(v); newVenues.push(r); }
  });
  let newRow = '';
  if (newArtists.length) {
    const artistItems = newArtists.map(r => `<li><span class="review-li-main">${escapeHtml(r.Artist)}</span>
      <span class="review-li-sub">${escapeHtml(place(r))} · ${escapeHtml(shortDate(r))}</span></li>`).join('');
    const venueItems = newVenues.map(r => `<li><span class="review-li-main">${escapeHtml(r.Venue)}</span>
      <span class="review-li-sub">${escapeHtml(shortDate(r))}</span></li>`).join('');
    const detail = `<div class="review-detail-title">New artists</div><ul class="review-list">${artistItems}</ul>`
      + (newVenues.length ? `<div class="review-detail-title">New venues</div><ul class="review-list">${venueItems}</ul>` : '');
    const sub = newVenues.length ? `· ${newVenues.length} new venue${newVenues.length !== 1 ? 's' : ''}` : '';
    newRow = reviewRow('reviewNewDetail', 'New to you', `${newArtists.length} artist${newArtists.length !== 1 ? 's' : ''}`, sub,
      'Show new artists and venues', detail);
  }

  panel.innerHTML = `
    <h2 class="review-title">${year} in Review</h2>
    <div class="review-stats">
      <div class="review-stat"><div class="review-stat-num">${inYear.length.toLocaleString()}</div>
        <div class="review-stat-label">Shows</div>${deltaText ? `<div class="review-stat-delta">${deltaText}</div>` : ''}</div>
      <div class="review-stat"><div class="review-stat-num">${artistCount.toLocaleString()}</div><div class="review-stat-label">Artists</div></div>
      <div class="review-stat"><div class="review-stat-num">${venueCount.toLocaleString()}</div><div class="review-stat-label">Venues</div></div>
    </div>
    <div class="stats-col-title">Shows per month</div>
    <div class="review-chart" role="img" aria-label="Shows per month in ${year}; busiest month was ${monthNames[peakMonth]} with ${maxMonth}">${bars}</div>
    <div class="review-months" aria-hidden="true">${letters}</div>
    ${venueRow || newRow ? `<div class="review-rows">${venueRow}${newRow}</div>` : ''}
  `;

  // Tapping anywhere on a row opens it (the round button already handles itself)
  panel.addEventListener('click', e => {
    if (e.target.closest('.ctrl-btn')) return;
    e.target.closest('.review-row-head')?.querySelector('.ctrl-btn')?.click();
  });

  panel.hidden = false;
}

function reviewRow(id, label, value, sub, ariaLabel, detailHtml) {
  return `<div class="review-row">
    <div class="review-row-head">
      <div class="review-row-text">
        <div class="review-label">${escapeHtml(label)}</div>
        <div class="review-value">${value}${sub ? ` <span class="review-sub">${escapeHtml(sub)}</span>` : ''}</div>
      </div>
      <button type="button" class="ctrl-btn" aria-expanded="false" aria-controls="${id}" aria-label="${escapeHtml(ariaLabel)}">⌄</button>
    </div>
    <div class="review-detail" id="${id}" hidden>${detailHtml}</div>
  </div>`;
}

function buildTimeline() {
  timelineData = {};
  rows.filter(r => isPastOrToday(r.Date)).forEach(r => {
    const y = yearOf(r);
    if (y) timelineData[y] = (timelineData[y] || 0) + 1;
  });
  window.addEventListener('resize', drawTimeline);
  requestAnimationFrame(drawTimeline);
}

function buildStats() {
  const past = rows.filter(r => isPastOrToday(r.Date));

  const artistCount = {};
  const venueCount = {};
  const venueDaySeen = new Set();
  past.forEach(r => {
    const a = norm(r.Artist);
    const v = norm(r.Venue);
    if (a) artistCount[a] = (artistCount[a] || 0) + 1;
    if (v && !norm(r.Festival)) {
      const dayKey = v + '|' + norm(r.Date);
      if (!venueDaySeen.has(dayKey)) {
        venueDaySeen.add(dayKey);
        venueCount[v] = (venueCount[v] || 0) + 1;
      }
    }
  });

  const topArtists = Object.entries(artistCount).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const topVenues  = Object.entries(venueCount).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const maxA = topArtists[0]?.[1] || 1;
  const maxV = topVenues[0]?.[1] || 1;

  function listHtml(items, max) {
    return items.map(([name, count], i) => `
      <li class="stats-item">
        <span class="stats-rank">${i + 1}</span>
        <div class="stats-bar-wrap">
          <div class="stats-name">${escapeHtml(name)}</div>
          <div class="stats-bar-track">
            <div class="stats-bar-fill" style="width:${Math.round((count / max) * 100)}%"></div>
          </div>
        </div>
        <span class="stats-count">${count}</span>
      </li>`).join('');
  }

  if (els.topArtistsList) els.topArtistsList.innerHTML = listHtml(topArtists, maxA);
  if (els.topVenuesList)  els.topVenuesList.innerHTML  = listHtml(topVenues, maxV);
}

function updateFeaturePage(key, action) {
  if (action === 'more') {
    featurePageState[key] = (featurePageState[key] || 0) + 1;
  } else {
    featurePageState[key] = Math.max(0, (featurePageState[key] || 0) - 1);
  }
  buildFeatures();
}

function bindFeatureButtons() {
  document.querySelectorAll('.see-more-btn').forEach(btn => {
    btn.onclick = e => {
      e.preventDefault();
      e.stopPropagation();
      updateFeaturePage(btn.dataset.feature, btn.dataset.action);
    };
  });
}

function bindDisclosureButtons() {
  document.querySelectorAll('.ctrl-btn[aria-controls]').forEach(btn => {
    btn.onclick = e => {
      e.preventDefault();
      e.stopPropagation();
      const panel = document.getElementById(btn.getAttribute('aria-controls'));
      const open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', String(!open));
      btn.style.transform = !open ? 'rotate(180deg)' : 'rotate(0deg)';
      if (panel) {
        panel.hidden = open;
        panel.classList.toggle('open', !open);
      }

      // Show nth pill when expanding, hide when collapsing
      const pill = btn.closest('.card-controls')?.querySelector('.nth-pill, .milestone-pill');
      if (pill) pill.classList.toggle('visible', !open);
    };
  });
}

let activeTab = 0;

function switchTab(index) {
  activeTab = index;
  document.querySelectorAll('.tab-btn').forEach((btn, i) => {
    btn.classList.toggle('active', i === index);
  });
  document.querySelectorAll('.tab-pane').forEach((pane, i) => {
    pane.classList.toggle('active', i === index);
  });
}

function buildTabs() {
  document.querySelectorAll('.tab-btn').forEach((btn, i) => {
    btn.addEventListener('click', () => switchTab(i));
  });
}

function setView(view) {
  const showHighlights = view === 'highlights';
  els.highlightsPanel.style.display = showHighlights ? '' : 'none';
  els.eventsPanel.style.display = showHighlights ? 'none' : '';
  const statsPanel = document.getElementById('statsPanel');
  if (statsPanel) statsPanel.style.display = showHighlights ? '' : 'none';
  const timelinePanel = document.getElementById('timelinePanel');
  if (timelinePanel) timelinePanel.style.display = showHighlights ? '' : 'none';
  const reviewPanel = document.getElementById('reviewPanel');
  if (reviewPanel) reviewPanel.style.display = showHighlights ? '' : 'none';
  els.toggleHighlights.classList.toggle('active', showHighlights);
  els.toggleEvents.classList.toggle('active', !showHighlights);
  els.toggleTrack?.classList.toggle('right', !showHighlights);
  if (showHighlights) requestAnimationFrame(drawTimeline);
}

function buildToggle() {
  els.toggleHighlights?.addEventListener('click', () => setView('highlights'));
  els.toggleEvents?.addEventListener('click', () => setView('events'));
  els.toggleTrack?.addEventListener('click', () => {
    const isHighlights = els.highlightsPanel.style.display !== 'none';
    setView(isHighlights ? 'events' : 'highlights');
  });
}

function attachEvents() {
  document.querySelectorAll('.sort-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      sortOrder = btn.dataset.sort;
      document.querySelectorAll('.sort-btn').forEach(b => b.classList.toggle('active', b === btn));
      render();
    });
  });

  els.search.addEventListener('input', () => {
    render();
    updateArtistMessage();
  });

  // Show/hide upcoming show number badge — tap on mobile, hover on desktop
  // Using touchend to avoid the 300ms delay and double-fire with click
  let touchMoved = false;
  document.addEventListener('touchstart', () => { touchMoved = false; }, { passive: true });
  document.addEventListener('touchmove', () => { touchMoved = true; }, { passive: true });
  document.addEventListener('touchend', e => {
    if (touchMoved) return;
    const line = e.target.closest('.feature-artist-line');
    if (!line) return;
    e.preventDefault();
    line.classList.toggle('revealed');
  });

  // Desktop click fallback (non-touch devices)
  document.addEventListener('click', e => {
    if (e.sourceCapabilities?.firesTouchEvents) return;
    const line = e.target.closest('.feature-artist-line');
    if (!line) return;
    line.classList.toggle('revealed');
  });

  document.addEventListener('click', e => {
    const btn = e.target.closest('.see-more-btn');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    updateFeaturePage(btn.dataset.feature, btn.dataset.action);
  });

  document.addEventListener('click', e => {
    const btn = e.target.closest('.ctrl-btn[aria-controls]');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const panel = document.getElementById(btn.getAttribute('aria-controls'));
    const open = btn.getAttribute('aria-expanded') === 'true';
    btn.setAttribute('aria-expanded', String(!open));
    btn.style.transform = !open ? 'rotate(180deg)' : 'rotate(0deg)';
    if (panel) {
      panel.hidden = open;
      panel.classList.toggle('open', !open);
    }

    // Show nth pill when expanding, hide when collapsing
    const pill = btn.closest('.card-controls')?.querySelector('.nth-pill, .milestone-pill');
    if (pill) pill.classList.toggle('visible', !open);
  });
}

async function main() {
  const response = await fetch(CSV_PATH);
  const lastModified = response.headers.get('Last-Modified');
  const text = await response.text();

  // Set last synced timestamp
  const syncEl = document.getElementById('lastSynced');
  if (syncEl) {
    const syncDate = lastModified ? new Date(lastModified) : new Date();
    const formatted = syncDate.toLocaleDateString('en-US', {
      month: 'long', day: 'numeric', year: 'numeric'
    }) + ' at ' + syncDate.toLocaleTimeString('en-US', {
      hour: 'numeric', minute: '2-digit', hour12: true
    });
    syncEl.textContent = `Last updated ${formatted}`;
  }

  rows = Papa.parse(text, { header: true, skipEmptyLines: true }).data;
  rows = rows.filter(r => norm(r.Date) && norm(r.Artist) && lower(r.Type) !== 'broadway');
  normalizeVenues(rows);
  normalizeArtists(rows);

  const pastRows = rows.filter(r => isPastOrToday(r.Date));
  const pastOrTodayCount = pastRows.length;

  // Build rotating hero stats
  const uniqueArtists = new Set(pastRows.map(r => norm(r.Artist))).size;
  const uniqueVenues = new Set(
    pastRows.filter(r => !norm(r.Festival) && norm(r.Venue)).map(r => norm(r.Venue))
  ).size;

  const byYear = {};
  pastRows.forEach(r => {
    const y = yearOf(r);
    if (y) byYear[y] = (byYear[y] || 0) + 1;
  });
  const topYear = Object.entries(byYear).sort((a, b) => b[1] - a[1])[0];

  const byMonth = {};
  pastRows.forEach(r => {
    const d = parseFlexibleDate(r.Date);
    if (!d) return;
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    byMonth[key] = (byMonth[key] || 0) + 1;
  });
  const topMonth = Object.entries(byMonth).sort((a, b) => b[1] - a[1])[0];
  const topMonthLabel = topMonth ? (() => {
    const [y, m] = topMonth[0].split('-');
    return new Date(+y, +m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  })() : '';

  const heroStats = [
    { value: pastOrTodayCount.toLocaleString(), label: 'total performances' },
    { value: uniqueArtists.toLocaleString(), label: 'artists' },
    { value: uniqueVenues.toLocaleString(), label: 'venues visited' },
    { value: topYear ? topYear[1].toLocaleString() : '', label: topYear ? `shows in ${topYear[0]}` : '' },
    { value: topMonth ? topMonth[1].toLocaleString() : '', label: `shows in ${topMonthLabel}` },
  ].filter(s => s.value);

  const heroStatEl = document.getElementById('totalCount');
  const heroLabelEl = document.getElementById('heroStatLabel');
  let heroIndex = 0;

  function showHeroStat(idx) {
    const stat = heroStats[idx % heroStats.length];
    heroStatEl.classList.add('fading');
    heroLabelEl.classList.add('fading');
    setTimeout(() => {
      heroStatEl.textContent = stat.value;
      heroLabelEl.textContent = stat.label;
      heroStatEl.classList.remove('fading');
      heroLabelEl.classList.remove('fading');
    }, 300);
  }

  showHeroStat(0);
  setInterval(() => { heroIndex++; showHeroStat(heroIndex); }, 4000);

  // Search clear button
  const searchClear = document.getElementById('searchClear');
  if (searchClear && els.search) {
    els.search.addEventListener('input', () => {
      searchClear.hidden = !els.search.value;
    });
    searchClear.addEventListener('click', () => {
      els.search.value = '';
      searchClear.hidden = true;
      render();
      updateArtistMessage();
    });
  }

  buildTimeline();
  buildYearReview();
  buildStats();
  buildFeatures();
  buildTabs();
  buildToggle();
  attachEvents();
  render();
  updateArtistMessage();
}

main().catch(err => {
  els.results.innerHTML = `<div class="empty">Could not load CSV. Make sure <strong>Events_Database.csv</strong> is in the repo root.</div>`;
  els.resultsCount.textContent = '0 found';
  console.error(err);
});
