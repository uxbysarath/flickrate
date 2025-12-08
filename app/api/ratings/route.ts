import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  // CORS headers - ALLOW ALL ORIGINS (for testing)
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };

  // Handle OPTIONS request for CORS preflight
  if (request.method === 'OPTIONS') {
    return new NextResponse(null, {
      status: 200,
      headers,
    });
  }

  const { searchParams } = new URL(request.url);

  const imdbID = searchParams.get('imdbID');
  const title = searchParams.get('title') || searchParams.get('t');
  const year = searchParams.get('year');
  const type = searchParams.get('type');
  const search = searchParams.get('search') || searchParams.get('s');
  const season = searchParams.get('Season');
  const episode = searchParams.get('Episode');

  const key = process.env.OMDB_KEY;

  if (!key) {
    return NextResponse.json(
      { error: 'OMDB API key not set' },
      { 
        status: 500,
        headers,
      }
    );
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
    // 3. Title lookup (can include season/episode for episodes)
    url += `&t=${encodeURIComponent(title)}`;
    if (year) url += `&y=${year}`;
    if (type) url += `&type=${type}`;
    if (season) url += `&Season=${season}`;
    if (episode) url += `&Episode=${episode}`;
  } else {
    return NextResponse.json(
      { error: 'Missing imdbID, title/t, or search/s' },
      { 
        status: 400,
        headers,
      }
    );
  }

  try {
    const response = await fetch(url);
    const data = await response.json();
    
    return NextResponse.json(data, { headers });
  } catch (error) {
    console.error('OMDb API error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch from OMDb' },
      { 
        status: 500,
        headers,
      }
    );
  }
}

// Also handle other HTTP methods if needed
export async function POST(request: Request) {
  return new NextResponse('Method not allowed', { status: 405 });
}

export async function PUT(request: Request) {
  return new NextResponse('Method not allowed', { status: 405 });
}

export async function DELETE(request: Request) {
  return new NextResponse('Method not allowed', { status: 405 });
}
