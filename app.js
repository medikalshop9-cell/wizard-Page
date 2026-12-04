import { commentPreviews } from './comments.js';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const header = document.querySelector('.site-header');
const progress = document.querySelector('.scroll-progress');
const menuButton = document.querySelector('.menu-toggle');
const mobileNav = document.querySelector('.mobile-nav');
const motionButton = document.querySelector('.motion-control');
const videos = [...document.querySelectorAll('[data-video]')];
const visibleVideos = new Set();
const blockedVideos = new Set();
const pendingVideoPlays = new WeakSet();
const commentsSection = document.querySelector('#voices');
const commentsGrid = document.querySelector('#comments-grid');
const commentsCounter = document.querySelector('#comments-counter');
const commentsAnnouncement = document.querySelector('#comments-announcement');
const commentsMotionButton = document.querySelector('#comments-motion');
const commentsTablet = window.matchMedia('(max-width: 960px)');
const commentsMobile = window.matchMedia('(max-width: 600px)');
let motionPaused = reducedMotion.matches;
let userMotionChoice = null;
let commentsPaused = reducedMotion.matches;
let userCommentsMotionChoice = null;
let scrollScheduled = false;
let commentsStart = 0;
let commentsVisible = false;
let commentsHovered = false;
let commentsFocused = false;
let commentsTimer = null;
let commentsSwapTimer = null;

if (!reducedMotion.matches) document.documentElement.classList.add('motion-ready');

function closeMenu({ restoreFocus = false } = {}) {
  const wasOpen = menuButton.getAttribute('aria-expanded') === 'true';
  menuButton.setAttribute('aria-expanded', 'false');
  menuButton.setAttribute('aria-label', 'Open navigation');
  mobileNav.classList.remove('is-open');
  mobileNav.inert = true;
  document.body.classList.remove('menu-open');
  if (restoreFocus && wasOpen) menuButton.focus();
}

menuButton.addEventListener('click', () => {
  if (menuButton.getAttribute('aria-expanded') === 'true') {
    closeMenu();
    return;
  }
  menuButton.setAttribute('aria-expanded', 'true');
  menuButton.setAttribute('aria-label', 'Close navigation');
  mobileNav.inert = false;
  mobileNav.classList.add('is-open');
  document.body.classList.add('menu-open');
});

mobileNav.querySelectorAll('a').forEach(link => link.addEventListener('click', () => closeMenu()));
document.querySelectorAll('.brand').forEach(link => link.addEventListener('click', () => closeMenu()));
document.addEventListener('keydown', event => {
  if (menuButton.getAttribute('aria-expanded') !== 'true') return;
  if (event.key === 'Escape') closeMenu({ restoreFocus: true });
  if (event.key !== 'Tab') return;
  const focusable = [menuButton, ...mobileNav.querySelectorAll('a')];
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
window.matchMedia('(min-width: 961px)').addEventListener('change', event => {
  if (event.matches) closeMenu();
});

function updateScroll() {
  const distance = document.documentElement.scrollHeight - window.innerHeight;
  progress.style.transform = `scaleX(${distance > 0 ? window.scrollY / distance : 0})`;
  header.classList.toggle('is-scrolled', window.scrollY > 30);
  scrollScheduled = false;
}

window.addEventListener('scroll', () => {
  if (!scrollScheduled) {
    scrollScheduled = true;
    window.requestAnimationFrame(updateScroll);
  }
}, { passive: true });
window.addEventListener('resize', updateScroll, { passive: true });
updateScroll();

if ('IntersectionObserver' in window) {
  const revealObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -24px 0px' });
  document.querySelectorAll('.reveal').forEach(element => revealObserver.observe(element));

  const sectionObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      document.querySelectorAll('.desktop-nav a').forEach(link => {
        const isActive = link.hash === `#${entry.target.id}`;
        link.classList.toggle('is-active', isActive);
        if (isActive) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    });
  }, { rootMargin: '-20% 0px -50% 0px' });
  document.querySelectorAll('main section[id]').forEach(section => sectionObserver.observe(section));
} else {
  document.documentElement.classList.remove('motion-ready');
}

function prepareVideo(video) {
  // Set the DOM properties as well as attributes before requesting iOS playback.
  video.defaultMuted = true;
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('muted', '');
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  const source = video.querySelector('source[data-src]');
  if (source) {
    source.src = source.dataset.src;
    source.removeAttribute('data-src');
    video.load();
  }
}

function needsVideoGesture() {
  return !motionPaused && [...visibleVideos].some(video => video.paused && blockedVideos.has(video));
}

function updateVideoControl() {
  const needsGesture = needsVideoGesture();
  motionButton.setAttribute('aria-pressed', String(motionPaused || needsGesture));
  const label = needsGesture ? 'Play background videos' : motionPaused ? 'Play background motion' : 'Pause background motion';
  motionButton.setAttribute('aria-label', label);
  motionButton.title = label;
}

function updateVideo(video) {
  if (motionPaused || document.hidden || !visibleVideos.has(video)) {
    video.pause();
  } else {
    prepareVideo(video);
    if (!video.paused || pendingVideoPlays.has(video)) return;
    pendingVideoPlays.add(video);
    video.play().then(() => {
      blockedVideos.delete(video);
      if (motionPaused || document.hidden || !visibleVideos.has(video)) video.pause();
      updateVideoControl();
    }).catch(error => {
      if (error.name === 'NotAllowedError') blockedVideos.add(video);
      updateVideoControl();
    }).finally(() => {
      pendingVideoPlays.delete(video);
    });
  }
  updateVideoControl();
}

function updateMotion() {
  document.body.classList.toggle('motion-paused', motionPaused);
  document.documentElement.classList.toggle('motion-paused', motionPaused);
  videos.forEach(video => {
    video.autoplay = !motionPaused;
    updateVideo(video);
  });
  updateVideoControl();
}

function updateCommentsMotion() {
  commentsMotionButton.setAttribute('aria-pressed', String(commentsPaused));
  commentsMotionButton.textContent = commentsPaused ? 'Resume comments' : 'Pause comments';
  commentsMotionButton.title = commentsPaused ? 'Resume comment rotation' : 'Pause comment rotation';
  if (commentsPaused && commentsSwapTimer !== null) paintCommentPage();
  scheduleCommentRotation();
}

function commentPageSize() {
  return commentsMobile.matches ? 2 : commentsTablet.matches ? 4 : 6;
}

function paintCommentPage() {
  window.clearTimeout(commentsSwapTimer);
  commentsSwapTimer = null;
  const pageSize = commentPageSize();
  const fragment = document.createDocumentFragment();
  const end = Math.min(commentsStart + pageSize, commentPreviews.length);
  commentPreviews.slice(commentsStart, end).forEach(preview => {
    const card = document.createElement('article');
    card.className = 'comment-card';
    const byline = document.createElement('div');
    byline.className = 'comment-byline';
    const name = document.createElement('h3');
    name.textContent = preview.name;
    byline.append(name);
    const affiliation = document.createElement('p');
    affiliation.className = 'comment-affiliation';
    affiliation.textContent = `${preview.role} · ${preview.organisation} · ${preview.country}`;
    const quote = document.createElement('blockquote');
    const text = document.createElement('p');
    text.textContent = preview.comment;
    quote.append(text);
    card.append(byline, affiliation, quote);
    fragment.append(card);
  });
  commentsGrid.replaceChildren(fragment);
  commentsGrid.classList.remove('is-changing');
  commentsCounter.textContent = `${commentsStart + 1}–${end} of ${commentPreviews.length} comments`;
  updateScroll();
}

function showCommentPage({ animate = false } = {}) {
  window.clearTimeout(commentsSwapTimer);
  if (animate && !commentsPaused && !motionPaused && !reducedMotion.matches) {
    commentsGrid.classList.add('is-changing');
    commentsSwapTimer = window.setTimeout(paintCommentPage, 240);
  } else {
    paintCommentPage();
  }
}

function moveCommentPage(direction, { announce = false } = {}) {
  const pageSize = commentPageSize();
  const pageCount = Math.ceil(commentPreviews.length / pageSize);
  const page = (Math.floor(commentsStart / pageSize) + direction + pageCount) % pageCount;
  commentsStart = page * pageSize;
  showCommentPage({ animate: true });
  if (announce) commentsAnnouncement.textContent = `Illustrative comments ${commentsStart + 1} to ${Math.min(commentsStart + pageSize, commentPreviews.length)} of ${commentPreviews.length}.`;
  scheduleCommentRotation();
}

function scheduleCommentRotation() {
  window.clearTimeout(commentsTimer);
  commentsTimer = null;
  if (commentsPaused || document.hidden || !commentsVisible || commentsHovered || commentsFocused) return;
  commentsTimer = window.setTimeout(() => moveCommentPage(1), 8000);
}

document.querySelector('#comments-previous').addEventListener('click', () => moveCommentPage(-1, { announce: true }));
document.querySelector('#comments-next').addEventListener('click', () => moveCommentPage(1, { announce: true }));
document.querySelector('.comments-controls').hidden = false;
commentsSection.addEventListener('pointerenter', event => {
  if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
  commentsHovered = true;
  scheduleCommentRotation();
});
commentsSection.addEventListener('pointerleave', () => {
  commentsHovered = false;
  scheduleCommentRotation();
});
commentsSection.addEventListener('focusin', () => {
  commentsFocused = true;
  scheduleCommentRotation();
});
commentsSection.addEventListener('focusout', event => {
  commentsFocused = commentsSection.contains(event.relatedTarget);
  scheduleCommentRotation();
});

function resizeCommentPage() {
  commentsStart = Math.floor(commentsStart / commentPageSize()) * commentPageSize();
  showCommentPage();
  scheduleCommentRotation();
}
commentsTablet.addEventListener('change', resizeCommentPage);
commentsMobile.addEventListener('change', resizeCommentPage);
showCommentPage();

if ('IntersectionObserver' in window) {
  const commentsObserver = new IntersectionObserver(entries => {
    commentsVisible = entries[0].isIntersecting;
    scheduleCommentRotation();
  }, { threshold: 0.1 });
  commentsObserver.observe(commentsSection);
} else {
  commentsVisible = true;
}

// Observe the section, whose size is stable on mobile, instead of the video layer.
const videoSections = new Map(videos.map(video => [video.closest('section'), video]));

function refreshVideoVisibility() {
  videos.forEach(video => {
    const bounds = video.closest('section').getBoundingClientRect();
    if (bounds.top < window.innerHeight && bounds.bottom > 0 && bounds.width > 0) visibleVideos.add(video);
    else visibleVideos.delete(video);
    updateVideo(video);
  });
}

videos.forEach(video => {
  prepareVideo(video);
  video.addEventListener('canplay', () => updateVideo(video));
  video.addEventListener('playing', () => {
    blockedVideos.delete(video);
    updateVideoControl();
  });
  video.addEventListener('pause', () => {
    if (!motionPaused && !document.hidden && visibleVideos.has(video)) blockedVideos.add(video);
    updateVideoControl();
  });
});

// Seed visibility before pausing anything, so initial autoplay is not cancelled.
refreshVideoVisibility();

if ('IntersectionObserver' in window) {
  const videoObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      const video = videoSections.get(entry.target);
      if (entry.isIntersecting) {
        visibleVideos.add(video);
      } else {
        visibleVideos.delete(video);
      }
      updateVideo(video);
    });
  }, { threshold: 0.01 });
  videoSections.forEach((video, section) => videoObserver.observe(section));
} else {
  window.addEventListener('scroll', refreshVideoVisibility, { passive: true });
}

function toggleMotion() {
  motionPaused = needsVideoGesture() ? false : !motionPaused;
  userMotionChoice = motionPaused;
  updateMotion();
}
motionButton.addEventListener('click', toggleMotion);

function retryVisibleVideos(event) {
  if (motionPaused || document.hidden || motionButton.contains(event.target)) return;
  visibleVideos.forEach(video => {
    if (video.paused) updateVideo(video);
  });
}

document.addEventListener('touchend', retryVisibleVideos, { passive: true });
document.addEventListener('pointerup', retryVisibleVideos, { passive: true });
document.addEventListener('keydown', retryVisibleVideos);
window.addEventListener('resize', refreshVideoVisibility, { passive: true });
window.addEventListener('orientationchange', refreshVideoVisibility, { passive: true });
commentsMotionButton.addEventListener('click', () => {
  commentsPaused = !commentsPaused;
  userCommentsMotionChoice = commentsPaused;
  updateCommentsMotion();
});
reducedMotion.addEventListener('change', event => {
  if (userMotionChoice === null) motionPaused = event.matches;
  if (userCommentsMotionChoice === null) commentsPaused = event.matches;
  document.documentElement.classList.toggle('motion-ready', !event.matches);
  updateMotion();
  updateCommentsMotion();
});
document.addEventListener('visibilitychange', () => {
  videos.forEach(updateVideo);
  scheduleCommentRotation();
});
window.addEventListener('pagehide', () => {
  videos.forEach(video => video.pause());
  window.clearTimeout(commentsTimer);
  if (commentsSwapTimer !== null) paintCommentPage();
});
window.addEventListener('pageshow', () => {
  refreshVideoVisibility();
  scheduleCommentRotation();
});
updateMotion();
updateCommentsMotion();
