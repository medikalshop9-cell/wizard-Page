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
let motionPaused = reducedMotion.matches;
let userMotionChoice = null;
let scrollScheduled = false;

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
      document.querySelectorAll('.desktop-nav a[href^="#"]').forEach(link => {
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
  if (!motionButton) return;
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
if (motionButton) motionButton.addEventListener('click', toggleMotion);

function retryVisibleVideos(event) {
  if (motionPaused || document.hidden || (motionButton && motionButton.contains(event.target))) return;
  visibleVideos.forEach(video => {
    if (video.paused) updateVideo(video);
  });
}

document.addEventListener('touchend', retryVisibleVideos, { passive: true });
document.addEventListener('pointerup', retryVisibleVideos, { passive: true });
document.addEventListener('keydown', retryVisibleVideos);
window.addEventListener('resize', refreshVideoVisibility, { passive: true });
window.addEventListener('orientationchange', refreshVideoVisibility, { passive: true });
reducedMotion.addEventListener('change', event => {
  if (userMotionChoice === null) motionPaused = event.matches;
  document.documentElement.classList.toggle('motion-ready', !event.matches);
  updateMotion();
});
document.addEventListener('visibilitychange', () => {
  videos.forEach(updateVideo);
});
window.addEventListener('pagehide', () => {
  videos.forEach(video => video.pause());
});
window.addEventListener('pageshow', () => {
  refreshVideoVisibility();
});
updateMotion();

async function apiRequest(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

function formatDate(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString || '';
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function setStatus(element, message, { isError = false, linkHref = '', linkLabel = '' } = {}) {
  if (!element) return;
  element.classList.toggle('is-error', isError);
  if (!linkHref) {
    element.textContent = message;
    return;
  }
  const link = document.createElement('a');
  link.href = linkHref;
  link.className = 'status-link';
  link.textContent = linkLabel || linkHref;
  element.replaceChildren(document.createTextNode(`${message} `), link);
}

function createCommentCard(item, { showPostLink = true } = {}) {
  const card = document.createElement('article');
  card.className = 'discussion-card';
  card.id = `comment-${item.id}`;

  const headerRow = document.createElement('div');
  headerRow.className = 'discussion-card-header';
  const author = document.createElement('h3');
  author.textContent = item.name;
  const date = document.createElement('span');
  date.className = 'discussion-meta';
  date.textContent = formatDate(item.createdAt);
  headerRow.append(author, date);
  card.append(headerRow);

  if (item.role) {
    const role = document.createElement('p');
    role.className = 'discussion-role';
    role.textContent = item.role;
    card.append(role);
  }

  if (item.topic) {
    const topic = document.createElement('p');
    topic.className = 'discussion-topic';
    topic.textContent = item.topic;
    card.append(topic);
  }

  const body = document.createElement('p');
  body.className = 'discussion-body';
  body.textContent = item.comment;
  card.append(body);

  const footer = document.createElement('div');
  footer.className = 'discussion-card-footer';
  const permalink = document.createElement('a');
  permalink.className = 'comment-permalink';
  permalink.href = item.postSlug
    ? `/blog.html?post=${encodeURIComponent(item.postSlug)}#comment-${encodeURIComponent(item.id)}`
    : `/blog.html#comment-${encodeURIComponent(item.id)}`;
  permalink.textContent = 'Direct link';
  footer.append(permalink);

  if (showPostLink && item.postSlug && item.postTitle) {
    const postLink = document.createElement('a');
    postLink.className = 'comment-post-link';
    postLink.href = `/blog.html?post=${encodeURIComponent(item.postSlug)}`;
    postLink.textContent = `On blog: ${item.postTitle}`;
    footer.append(postLink);
  }

  card.append(footer);
  return card;
}

const commentListVersions = new WeakMap();

function renderCommentList(listElement, countElement, items, options = {}) {
  if (countElement) {
    countElement.textContent = `${items.length} ${items.length === 1 ? 'comment' : 'comments'}`;
  }
  const version = JSON.stringify(items);
  if (commentListVersions.get(listElement) === version) return;
  commentListVersions.set(listElement, version);
  if (items.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'discussion-empty';
    empty.textContent = 'No comments yet. Be the first to drop a comment.';
    listElement.replaceChildren(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  items.forEach(item => fragment.append(createCommentCard(item, options)));
  listElement.replaceChildren(fragment);
}

function focusHashTarget() {
  if (!window.location.hash) return;
  const target = document.getElementById(window.location.hash.slice(1));
  if (target) {
    target.classList.add('is-highlighted');
    target.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'center' });
  }
}

// The browser receives change notifications from our server. Firebase credentials
// remain in the server process; the existing forms and cards do not change.
const communitySubscribers = new Set();
let communityStream = null;
let communityVersion = null;
let communityNotification = null;
let communityReconnect = null;

function refreshCommunity() {
  window.clearTimeout(communityNotification);
  communityNotification = window.setTimeout(() => {
    if (document.hidden || navigator.onLine === false) return;
    communitySubscribers.forEach(callback => callback());
  }, 100);
}

function connectCommunity() {
  window.clearTimeout(communityReconnect);
  if (document.hidden || navigator.onLine === false || communityStream || !communitySubscribers.size || !window.EventSource) return;
  communityStream = new EventSource('/api/live');
  communityStream.addEventListener('community', event => {
    try {
      const revision = JSON.parse(event.data);
      if (revision.version !== communityVersion) {
        communityVersion = revision.version;
        refreshCommunity();
      }
    } catch { /* Ignore an incomplete notification; the fallback refresh still runs. */ }
  });
  communityStream.addEventListener('unavailable', () => {
    communityStream?.close();
    communityStream = null;
    communityReconnect = window.setTimeout(connectCommunity, 15000);
  });
}

function serialRefresh(task) {
  let running = false;
  let queued = false;
  return async () => {
    if (running) { queued = true; return; }
    running = true;
    try {
      do { queued = false; await task(); } while (queued);
    } finally { running = false; }
  };
}

function subscribeCommunity(callback) {
  communitySubscribers.add(callback);
  connectCommunity();
}

window.setInterval(() => {
  if (!communityStream || communityStream.readyState !== 1) refreshCommunity();
}, 15000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    communityStream?.close();
    communityStream = null;
    window.clearTimeout(communityReconnect);
  } else { connectCommunity(); refreshCommunity(); }
});
window.addEventListener('online', () => { connectCommunity(); refreshCommunity(); });
window.addEventListener('pageshow', connectCommunity);
window.addEventListener('pagehide', () => {
  communityStream?.close();
  communityStream = null;
  window.clearTimeout(communityReconnect);
  window.clearTimeout(communityNotification);
});

const voicesGrid = document.querySelector('#comments-grid');
if (voicesGrid) {
  let currentVoices = null;
  let firstVoicesLoad = true;
  const loadVoices = serialRefresh(async () => {
    try {
      const data = await apiRequest('/api/discussions');
      if (!data.configured) return;
      const comments = data.comments || [];
      const version = JSON.stringify(comments);
      if (version === currentVoices) return;
      currentVoices = version;
      const fragment = document.createDocumentFragment();
      comments.forEach(comment => {
        const card = document.createElement('article');
        card.className = 'comment-card';
        card.id = `voice-${comment.id}`;
        const byline = document.createElement('div');
        byline.className = 'comment-byline';
        const name = document.createElement('h3');
        name.textContent = comment.name;
        byline.append(name);
        const affiliation = document.createElement('p');
        affiliation.className = 'comment-affiliation';
        affiliation.textContent = comment.role || 'Community';
        const quote = document.createElement('blockquote');
        const text = document.createElement('p');
        text.textContent = comment.comment;
        quote.append(text);
        card.append(byline, affiliation, quote);
        fragment.append(card);
      });
      if (comments.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'discussion-empty';
        empty.textContent = 'Join the conversation on the Blog.';
        fragment.append(empty);
      }
      voicesGrid.replaceChildren(fragment);
      if (firstVoicesLoad) { focusHashTarget(); firstVoicesLoad = false; }
      updateScroll();
    } catch { /* Retain the existing voices during a temporary connection failure. */ }
  });
  loadVoices();
  subscribeCommunity(loadVoices);
}

const discussionForm = document.querySelector('#discussion-form');
if (discussionForm) {
  const listElement = document.querySelector('#discussion-list');
  const countElement = document.querySelector('#discussion-count');
  const statusElement = document.querySelector('#discussion-status');
  const submitButton = discussionForm.querySelector('button[type="submit"]');
  const nameInput = document.querySelector('#comment-name');
  const roleInput = document.querySelector('#comment-role');
  const topicInput = document.querySelector('#comment-topic');
  const bodyInput = document.querySelector('#comment-body');
  const websiteInput = document.querySelector('#comment-website');
  let comments = [];
  let initialDiscussionLoad = true;

  const loadDiscussions = async () => {
    try {
      const data = await apiRequest('/api/discussions');
      if (!data.configured) {
        countElement.textContent = 'Unavailable';
        setStatus(
          statusElement,
          'Community updates are temporarily unavailable. Please try again shortly.',
          { isError: true }
        );
        return;
      }
      comments = data.comments || [];
      renderCommentList(listElement, countElement, comments, { showPostLink: true });
      if (initialDiscussionLoad) { focusHashTarget(); initialDiscussionLoad = false; }
    } catch (error) {
      countElement.textContent = 'Unavailable';
      setStatus(statusElement, error.message, { isError: true });
    }
    updateScroll();
  };

  const refreshDiscussions = serialRefresh(loadDiscussions);
  refreshDiscussions();
  subscribeCommunity(refreshDiscussions);

  discussionForm.addEventListener('submit', async event => {
    event.preventDefault();
    const payload = {
      name: nameInput.value.trim(),
      role: roleInput.value.trim(),
      topic: topicInput ? topicInput.value.trim() : '',
      comment: bodyInput.value.trim(),
      website: websiteInput ? websiteInput.value : '',
    };
    if (!payload.name || !payload.comment) {
      setStatus(statusElement, 'Please enter both your name and a comment.', { isError: true });
      return;
    }

    submitButton.disabled = true;
    setStatus(statusElement, 'Posting comment...');
    try {
      const data = await apiRequest('/api/discussions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      comments = [data.comment, ...comments];
      renderCommentList(listElement, countElement, comments, { showPostLink: true });
      discussionForm.reset();
      window.history.replaceState(null, '', data.url);
      const postedCard = document.getElementById(`comment-${data.comment.id}`);
      if (postedCard) postedCard.classList.add('is-highlighted');
      setStatus(statusElement, 'Comment posted and live.', {
        linkHref: data.url,
        linkLabel: 'View permalink',
      });
      updateScroll();
    } catch (error) {
      setStatus(statusElement, error.message, { isError: true });
    } finally {
      submitButton.disabled = false;
    }
  });
}

const blogContainer = document.querySelector('#blog-container');
if (blogContainer) {
  const blogForm = document.querySelector('#blog-form');
  const blogFormStatus = document.querySelector('#blog-form-status');
  const blogLoadStatus = document.querySelector('#blog-load-status');
  const adminField = document.querySelector('#blog-admin-field');
  const adminInput = document.querySelector('#blog-admin-key');
  const publishPanel = document.querySelector('#blog-publish-panel');
  const titleInput = document.querySelector('#blog-post-title');
  const authorInput = document.querySelector('#blog-post-author');
  const summaryInput = document.querySelector('#blog-post-summary');
  const contentInput = document.querySelector('#blog-post-content');

  const getRequestedSlug = () => new URLSearchParams(window.location.search).get('post');
  let activePostKey = null;
  let postListKey = null;
  let refreshPostComments = null;

  const renderPostList = posts => {
    const key = JSON.stringify(posts);
    if (postListKey === key && activePostKey === null) return;
    postListKey = key;
    activePostKey = null;
    refreshPostComments = null;
    if (posts.length === 0) {
      const panel = document.createElement('div');
      panel.className = 'subpage-panel';
      const title = document.createElement('p');
      title.className = 'panel-title';
      title.textContent = 'No posts published yet.';
      const copy = document.createElement('p');
      copy.className = 'panel-copy';
      copy.textContent = 'Publish a post above, or join the discussion below.';
      const actions = document.createElement('div');
      actions.className = 'subpage-actions';
      const link = document.createElement('a');
      link.className = 'button button-lime';
      link.href = '/blog.html#discussion';
      link.textContent = 'Join the discussion';
      actions.append(link);
      panel.append(title, copy, actions);
      blogContainer.replaceChildren(panel);
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'blog-grid';
    posts.forEach(post => {
      const card = document.createElement('article');
      card.className = 'blog-card';

      const meta = document.createElement('p');
      meta.className = 'discussion-meta';
      meta.textContent = `${post.author} · ${formatDate(post.createdAt)}`;

      const heading = document.createElement('h2');
      const link = document.createElement('a');
      const postUrl = `/blog.html?post=${encodeURIComponent(post.slug)}`;
      link.href = postUrl;
      link.textContent = post.title;
      heading.append(link);

      const excerpt = document.createElement('p');
      excerpt.className = 'blog-excerpt';
      excerpt.textContent = post.summary || (post.content.length > 180 ? `${post.content.slice(0, 180)}...` : post.content);

      const footer = document.createElement('div');
      footer.className = 'blog-card-footer';
      const readLink = document.createElement('a');
      readLink.className = 'text-link';
      readLink.href = postUrl;
      readLink.append(document.createTextNode('Read post & comments'));
      const line = document.createElement('span');
      line.className = 'link-line';
      line.setAttribute('aria-hidden', 'true');
      readLink.append(line);

      const commentBadge = document.createElement('span');
      commentBadge.className = 'thread-count';
      commentBadge.textContent = `${post.commentCount} ${post.commentCount === 1 ? 'comment' : 'comments'}`;
      footer.append(readLink, commentBadge);

      card.append(meta, heading, excerpt, footer);
      grid.append(card);
    });
    blogContainer.replaceChildren(grid);
  };

  const renderSinglePost = async post => {
    const key = JSON.stringify({ ...post, commentCount: undefined });
    if (activePostKey === key && refreshPostComments) {
      await refreshPostComments();
      return;
    }
    activePostKey = key;
    postListKey = null;
    refreshPostComments = null;
    const wrapper = document.createElement('div');
    wrapper.className = 'blog-single';

    const backLink = document.createElement('a');
    backLink.className = 'text-link blog-back-link';
    backLink.href = '/blog.html';
    backLink.append(document.createTextNode('← All blog posts'));
    const backLine = document.createElement('span');
    backLine.className = 'link-line';
    backLine.setAttribute('aria-hidden', 'true');
    backLink.append(backLine);
    wrapper.append(backLink);

    const article = document.createElement('article');
    article.className = 'blog-article';
    const meta = document.createElement('p');
    meta.className = 'discussion-meta';
    meta.textContent = `${post.author} · ${formatDate(post.createdAt)}`;
    const title = document.createElement('h2');
    title.className = 'blog-article-title';
    title.textContent = post.title;
    article.append(meta, title);

    if (post.summary) {
      const summary = document.createElement('p');
      summary.className = 'blog-article-summary';
      summary.textContent = post.summary;
      article.append(summary);
    }

    const contentBlock = document.createElement('div');
    contentBlock.className = 'blog-article-content';
    post.content.split(/\n{2,}/).forEach(paragraph => {
      const p = document.createElement('p');
      p.textContent = paragraph.trim();
      if (p.textContent) contentBlock.append(p);
    });
    article.append(contentBlock);
    wrapper.append(article);

    const commentsSection = document.createElement('section');
    commentsSection.className = 'blog-comments-section';
    commentsSection.setAttribute('aria-labelledby', 'post-comments-heading');

    const threadHeader = document.createElement('div');
    threadHeader.className = 'thread-header';
    const commentsHeading = document.createElement('h3');
    commentsHeading.id = 'post-comments-heading';
    commentsHeading.textContent = 'Comments on this post';
    const countElement = document.createElement('span');
    countElement.className = 'thread-count';
    countElement.textContent = 'Loading...';
    threadHeader.append(commentsHeading, countElement);

    const layout = document.createElement('div');
    layout.className = 'discussion-layout blog-comments-layout';

    const form = document.createElement('form');
    form.className = 'discussion-form';
    form.noValidate = true;

    const createInputField = (id, labelText, type, name, placeholder, required, maxLength) => {
      const field = document.createElement('div');
      field.className = 'form-field';
      const label = document.createElement('label');
      label.htmlFor = id;
      label.textContent = labelText;
      const input = type === 'textarea' ? document.createElement('textarea') : document.createElement('input');
      input.id = id;
      input.name = name;
      if (type !== 'textarea') input.type = type;
      else input.rows = 4;
      input.placeholder = placeholder;
      input.required = required;
      input.maxLength = maxLength;
      field.append(label, input);
      return { field, input };
    };

    const nameField = createInputField('post-comment-name', 'Name', 'text', 'name', 'Your name', true, 80);
    const roleField = createInputField('post-comment-role', 'Role or school (optional)', 'text', 'role', 'e.g. Teacher, School Name', false, 100);
    const bodyField = createInputField('post-comment-body', 'Comment', 'textarea', 'comment', 'Drop a comment on this post...', true, 2000);

    const hpWrap = document.createElement('div');
    hpWrap.className = 'honeypot-field';
    hpWrap.setAttribute('aria-hidden', 'true');
    const hpInput = document.createElement('input');
    hpInput.type = 'text';
    hpInput.name = 'website';
    hpInput.tabIndex = -1;
    hpInput.autocomplete = 'off';
    hpWrap.append(hpInput);

    const actions = document.createElement('div');
    actions.className = 'form-actions';
    const submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.className = 'button button-lime';
    submitBtn.textContent = 'Post comment';
    actions.append(submitBtn);

    const formStatus = document.createElement('p');
    formStatus.className = 'form-status';
    formStatus.setAttribute('role', 'status');
    formStatus.setAttribute('aria-live', 'polite');

    form.append(nameField.field, roleField.field, bodyField.field, hpWrap, actions, formStatus);

    const listElement = document.createElement('div');
    listElement.className = 'discussion-list';

    layout.append(form, listElement);
    commentsSection.append(threadHeader, layout);
    wrapper.append(commentsSection);
    blogContainer.replaceChildren(wrapper);

    let postComments = [];
    let initialCommentLoad = true;
    refreshPostComments = async () => {
      try {
        const data = await apiRequest(`/api/discussions?postId=${encodeURIComponent(post.id)}`);
        if (!wrapper.isConnected) return;
        postComments = data.comments || [];
        renderCommentList(listElement, countElement, postComments, { showPostLink: false });
        if (initialCommentLoad) { focusHashTarget(); initialCommentLoad = false; }
      } catch (error) {
        countElement.textContent = 'Unavailable';
        setStatus(formStatus, error.message, { isError: true });
      }
    };
    await refreshPostComments();

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const payload = {
        postId: post.id,
        name: nameField.input.value.trim(),
        role: roleField.input.value.trim(),
        comment: bodyField.input.value.trim(),
        website: hpInput.value,
      };
      if (!payload.name || !payload.comment) {
        setStatus(formStatus, 'Please enter both your name and a comment.', { isError: true });
        return;
      }
      submitBtn.disabled = true;
      setStatus(formStatus, 'Posting comment...');
      try {
        const res = await apiRequest('/api/discussions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        postComments = [res.comment, ...postComments];
        renderCommentList(listElement, countElement, postComments, { showPostLink: false });
        form.reset();
        const card = document.getElementById(`comment-${res.comment.id}`);
        if (card) card.classList.add('is-highlighted');
        setStatus(formStatus, 'Comment posted and also visible in', {
          linkHref: `/#voice-${encodeURIComponent(res.comment.id)}`,
          linkLabel: 'Voices',
        });
        updateScroll();
      } catch (error) {
        setStatus(formStatus, error.message, { isError: true });
      } finally {
        submitBtn.disabled = false;
      }
    });
  };

  const loadBlogs = async () => {
    const slug = getRequestedSlug();
    const communitySection = document.querySelector('#discussion');
    if (communitySection) communitySection.hidden = Boolean(slug);
    setStatus(blogLoadStatus, '');
    try {
      const query = slug ? `?slug=${encodeURIComponent(slug)}` : '';
      const data = await apiRequest(`/api/blogs${query}`);
      if (slug !== getRequestedSlug()) return;
      if (adminField && data.adminKeyRequired === false) {
        adminField.hidden = true;
      }
      if (!data.configured) {
        setStatus(
          blogLoadStatus,
          'Community updates are temporarily unavailable. Please try again shortly.',
          { isError: true }
        );
        return;
      }
      const posts = data.posts || [];
      if (slug) {
        if (posts.length === 0) {
          activePostKey = null;
          refreshPostComments = null;
          const panel = document.createElement('div');
          panel.className = 'subpage-panel';
          const title = document.createElement('p');
          title.className = 'panel-title';
          title.textContent = 'Post not found.';
          const actions = document.createElement('div');
          actions.className = 'subpage-actions';
          const back = document.createElement('a');
          back.className = 'button button-lime';
          back.href = '/blog.html';
          back.textContent = 'Back to all posts';
          actions.append(back);
          panel.append(title, actions);
          blogContainer.replaceChildren(panel);
        } else {
          await renderSinglePost(posts[0]);
        }
      } else {
        renderPostList(posts);
      }
    } catch (error) {
      setStatus(blogLoadStatus, error.message, { isError: true });
    }
    updateScroll();
  };

  const refreshBlogs = serialRefresh(loadBlogs);
  refreshBlogs();
  subscribeCommunity(refreshBlogs);
  window.addEventListener('popstate', refreshBlogs);

  if (blogForm) {
    const submitBtn = blogForm.querySelector('button[type="submit"]');
    blogForm.addEventListener('submit', async event => {
      event.preventDefault();
      const payload = {
        title: titleInput.value.trim(),
        author: authorInput.value.trim(),
        summary: summaryInput.value.trim(),
        content: contentInput.value.trim(),
      };
      if (!payload.title || !payload.author || !payload.content) {
        setStatus(blogFormStatus, 'Title, author, and article content are required.', { isError: true });
        return;
      }
      submitBtn.disabled = true;
      setStatus(blogFormStatus, 'Publishing post...');
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (adminInput && adminInput.value.trim()) {
          headers['x-admin-key'] = adminInput.value.trim();
        }
        const data = await apiRequest('/api/blogs', {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
        blogForm.reset();
        if (publishPanel) publishPanel.open = false;
        window.history.pushState(null, '', data.url);
        setStatus(blogFormStatus, 'Published and live:', {
          linkHref: data.url,
          linkLabel: data.post.title,
        });
        await renderSinglePost(data.post);
        updateScroll();
      } catch (error) {
        setStatus(blogFormStatus, error.message, { isError: true });
      } finally {
        submitBtn.disabled = false;
      }
    });
  }
}
