import { NextResponse } from 'next/server';

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);

  const imdbID = searchParams.get('imdbID');
  const title = searchParams.get('title');
  const year = searchParams.get('year');
  const type = searchParams.get('type'); // movie | series | episode
  const key = process.env.OMDB_KEY;

  if (!key) {
    return NextResponse.json({ error: 'OMDB API key not set' }, { status: 500 });
  }

  // Build OMDb URL dynamically
  let url = `https://www.omdbapi.com/?apikey=${key}`;

  if (imdbID) {
    url += `&i=${imdbID}`;
  } else if (title) {
    url += `&t=${encodeURIComponent(title)}`;
    if (year) url += `&y=${year}`;
    if (type) url += `&type=${type}`;
  } else {
    return NextResponse.json(
      { error: 'Missing imdbID or title' },
      { status: 400 }
    );
  }

  try {
    const response = await fetch(url);
    const data = await response.json();
    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: 'Failed to fetch from OMDb' },
      { status: 500 }
    );
  }
}
