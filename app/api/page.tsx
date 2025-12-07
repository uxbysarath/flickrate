import type { NextApiRequest, NextApiResponse } from 'next';

type MovieData = {
  Title?: string;
  Year?: string;
  Rated?: string;
  Released?: string;
  Runtime?: string;
  Genre?: string;
  Director?: string;
  Writer?: string;
  Actors?: string;
  Plot?: string;
  Language?: string;
  Country?: string;
  Awards?: string;
  Poster?: string;
  Ratings?: { Source: string; Value: string }[];
  Metascore?: string;
  imdbRating?: string;
  imdbVotes?: string;
  imdbID?: string;
  Type?: string;
  DVD?: string;
  BoxOffice?: string;
  Production?: string;
  Website?: string;
  Response?: string;
  [key: string]: any; // for extra fields
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<MovieData | { error: string }>
) {
  const { imdbID } = req.query;
  const key = process.env.OMDB_KEY;

  if (!imdbID || typeof imdbID !== 'string') {
    res.status(400).json({ error: 'Invalid or missing imdbID' });
    return;
  }

  if (!key) {
    res.status(500).json({ error: 'OMDB API key is not set' });
    return;
  }

  try {
    const response = await fetch(`https://www.omdbapi.com/?i=${imdbID}&apikey=${key}`);
    const data: MovieData = await response.json();
    res.status(200).json(data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch movie data' });
  }
}
