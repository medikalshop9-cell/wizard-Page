import {
  createDiscussionComment,
  enforceRateLimit,
  listDiscussionComments,
  readJsonBody,
  sendApiError,
  sendJson,
} from './_store.mjs';

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'GET') {
      const postId = url.searchParams.get('postId') || undefined;
      const result = await listDiscussionComments({ postId });
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST') {
      enforceRateLimit(req, 'discussion-post', 25);
      const body = await readJsonBody(req);
      const comment = await createDiscussionComment(body);
      const urlPath = comment.postSlug
        ? `/blog.html?post=${encodeURIComponent(comment.postSlug)}#comment-${encodeURIComponent(comment.id)}`
        : `/blog.html#comment-${encodeURIComponent(comment.id)}`;
      sendJson(res, 201, { comment, url: urlPath });
      return;
    }

    res.setHeader('Allow', 'GET, POST');
    sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    sendApiError(res, error);
  }
}
