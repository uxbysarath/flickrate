import { NextResponse } from 'next/server';

export async function handler(req: Request, res) {

  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  
  const { searchParams } = new URL(req.url);

  const imdbID = searchParams.get('imdbID');

  const title = searchParams.get('title') || searchParams.get('t');
  const year = searchParams.get('year');
  const type = searchParams.get('type');

  const search = searchParams.get('search') || searchParams.get('s'); // NEW

  const key = process.env.OMDB_KEY;

  if (!key) {
    return NextResponse.json({ error: 'OMDB API key not set' }, { status: 500 });
  }

  // Build URL dynamically
  let url = `https://www.omdbapi.com/?apikey=${key}`;

  if (imdbID) {
    // 1. IMDb ID lookup
    url += `&i=${imdbID}`;
  } else if (search) {
    // 2. Search mode (returns list)
    url += `&s=${encodeURIComponent(search)}`;
    if (type) url += `&type=${type}`;
    if (year) url += `&y=${year}`;
  } else if (title) {
    // 3. Title lookup
    url += `&t=${encodeURIComponent(title)}`;
    if (year) url += `&y=${year}`;
    if (type) url += `&type=${type}`;
  } else {
    return NextResponse.json(
      { error: 'Missing imdbID, title/t, or search/s' },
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
