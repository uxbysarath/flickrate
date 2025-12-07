import { NextResponse } from 'next/server';

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const imdbID = searchParams.get('imdbID');
  const key = process.env.OMDB_KEY;

  if (!imdbID) {
    return NextResponse.json({ error: 'Missing imdbID' }, { status: 400 });
  }

  if (!key) {
    return NextResponse.json({ error: 'OMDB API key not set' }, { status: 500 });
  }

  try {
    const response = await fetch(`https://www.omdbapi.com/?i=${imdbID}&apikey=${key}`);
    const data = await response.json();
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json({ error: 'Failed to fetch movie data' }, { status: 500 });
  }
}
