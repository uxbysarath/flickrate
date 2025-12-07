export default async function handler(req, res) {
  const { imdbID } = req.query;
  const key = process.env.OMDB_KEY;

  const data = await fetch(`https://www.omdbapi.com/?i=${imdbID}&apikey=${key}`)
    .then(r => r.json());

  res.status(200).json(data);
}
