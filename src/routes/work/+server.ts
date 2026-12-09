import { resolve } from '$app/paths';
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * The Year page's address until it moved to /year. Bookmarks, and an app added to a home screen
 * while this was its start page, still open here.
 */
export const GET: RequestHandler = ({ url }) => {
	redirect(308, resolve('/year') + url.search);
};
