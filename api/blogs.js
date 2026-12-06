import {
  createBlogPost,
  deleteBlogPost,
  enforceRateLimit,
  listBlogPosts,
  readJsonBody,
  requireBlogAdmin,
  sendApiError,
  sendJson,
} from './_store.mjs';

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'GET') {
      const slug = url.searchParams.get('slug') || undefined;
      const result = await listBlogPosts({ slug });
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST') {
      enforceRateLimit(req, 'blog-write', 20);
      const body = await readJsonBody(req);
      requireBlogAdmin(req, body);
      const post = await createBlogPost(body);
      sendJson(res, 201, { post, url: `/blog.html?post=${encodeURIComponent(post.slug)}` });
      return;
    }

    if (req.method === 'DELETE') {
      enforceRateLimit(req, 'blog-write', 20);
      const body = await readJsonBody(req);
      requireBlogAdmin(req, body);
      const id = url.searchParams.get('id') || body.id;
      await deleteBlogPost(id);
      sendJson(res, 200, { deleted: true });
      return;
    }

    res.setHeader('Allow', 'GET, POST, DELETE');
    sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    sendApiError(res, error);
  }
}
