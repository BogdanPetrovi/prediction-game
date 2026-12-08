import { Request, Response } from "express";
import redisClient, { MATCHES_CACHE_TTL } from "../config/redis.js";
import database from "../database/database.js";
import { findEvent } from "../utils/pandascore.js";
import AppError from "../utils/customErrorHandlers/appError.js";
import { calculationHours, event, eventQuery, eventSearch, matchList, matchResult, newMatch, prize } from "../schemas/admin.schemas.js";
import getActiveMatches from "../utils/getActiveMatches.js";
import calculatePoints from "../utils/calculatePoints.js";
import formatDateAndTime from "../utils/formatDateAndTime.js";
import sendMatchesNotification from "../utils/sendMatchesNotification.js";
import TeamNames from "../types/TeamNames.js";
import { getCalculationHours, getNextCalculation, setCalculationHours } from "../utils/calculationScheduler.js";
import { fetchMatchesNow } from "../utils/fetchScheduler.js";


export const adminMatches = async (req: Request, res: Response) => {
  const activeEvent = await redisClient.get("active_event")
  if(!activeEvent)
    return res.status(200).json({ matches: null, expire: null, source: null })

  const expire = await redisClient.ttl("matches")
  const source = expire === -2 ? 'database' : 'redis'

  const matches = await getActiveMatches(activeEvent)

  const matchesArrayWithGuesses = await Promise.all(
    matches.map(async (match) => {
      const result = await database.query("SELECT COUNT(*) AS guesses FROM predictions WHERE match_id=$1;", [match.id])
      return { ...match, guesses: Number(result.rows[0].guesses) }
    })
  )

  return res.status(200).json({
    matches: matchesArrayWithGuesses,
    expire: source === 'redis' ? expire : null,
    source
   })
}

export const updateMatches = async(req: Request, res: Response) => {
  if(!req.body || !req.body.updatedList)
    throw new AppError("You need to provide list of matches", 400)

  const { updatedList } = req.body

  const parsedUpdatedList = matchList.parse(updatedList)

  await redisClient.del("matches")
  await redisClient.set("matches", JSON.stringify(parsedUpdatedList), {
    EX: MATCHES_CACHE_TTL
  })

  return res.sendStatus(200)
}

export const searchEvent = async (req: Request, res: Response) => {
  const { query } = eventSearch.parse(req.query)

  console.log(`Checking PandaScore for event at ${ formatDateAndTime() }`)
  const event = await findEvent(query)

  const result = await database.query("SELECT * FROM events WHERE id=$1;", [event.id])

  if(result.rows.length > 0){
    return res.status(200).json({
      id: result.rows[0].id,
      logo: result.rows[0].logo,
      name: result.rows[0].name,
      startDate: result.rows[0].start_date,
      endDate: result.rows[0].end_date
    })
  }

  return res.status(200).json(event)
}

export const searchParentEvent = async (req: Request, res: Response) => {
  const { eventId } = eventQuery.parse(req.query)
  
  const result = await database.query("SELECT * FROM events WHERE id=$1 AND parent_event_id IS NULL;", [eventId])

  if(result.rows.length < 1)
    throw new AppError("Event with this id doesn't exist in database, please add it first! Problem also may occure if it has parent event too.", 404)

  res.sendStatus(200)
}

export const eventUpsert = async (req: Request, res: Response) => {
  if(!req.body)
    throw new AppError("You need to provide event", 400)

  const parsedEvent = event.parse(req.body)

  const result = await database.query(`INSERT INTO events (id, name, logo, start_date, end_date, is_active, parent_event_id)
                                       VALUES ($1, $2, $3, $4, $5, $6, $7)
                                       ON CONFLICT (id)
                                       DO UPDATE SET name = EXCLUDED.name, logo = EXCLUDED.logo, start_date = EXCLUDED.start_date,
                                          end_date = EXCLUDED.end_date, is_active = EXCLUDED.is_active, 
                                          parent_event_id = EXCLUDED.parent_event_id;`,
                                       [parsedEvent.id, parsedEvent.name, parsedEvent.logo, parsedEvent.startDate, parsedEvent.endDate,
                                        parsedEvent.isActive, parsedEvent.parentEventId || null])
  
  await redisClient.del("active_event")
  await redisClient.del("matches")
  if(parsedEvent.isActive){
    await redisClient.del("active_parent_event")
    await redisClient.set("active_event", parsedEvent.id)
    await redisClient.set("active_parent_event", parsedEvent.parentEventId || parsedEvent.id)
    await fetchMatchesNow()
  }

  return res.sendStatus(200)
}

export const appVersion = (req: Request, res: Response) => {
  return res.json({ 
    version: "1.0.0", 
    downloadUrl: "https://countersite.gg/app/countersite.apk" 
  });
}

export const manualCalculation = async (req: Request, res: Response) => {
  await calculatePoints();
  return res.sendStatus(200)
}

export const calculationSchedule = async (req: Request, res: Response) => {
  const hours = await getCalculationHours()

  return res.status(200).json({ hours, nextCalculation: getNextCalculation() })
}

export const updateCalculationSchedule = async (req: Request, res: Response) => {
  if(!req.body || !req.body.hours)
    throw new AppError("You need to provide hours", 400)

  const parsedHours = calculationHours.parse(req.body.hours)

  await setCalculationHours(parsedHours)

  return res.sendStatus(200)
}

export const addPrize = async (req: Request, res: Response) => {
   if(!req.body || !req.body.prize)
    throw new AppError("You need to provide list of matches", 400) 

   const formatedPrize = prize.parse(req.body.prize)

  const result = await database.query('INSERT INTO prizes (event_id, skin_name, skin_image, place) VALUES ($1, $2, $3, $4);', 
    [formatedPrize.eventId, formatedPrize.skinName, formatedPrize.skinImage, formatedPrize.place])

  return res.sendStatus(200)
}

export const prizeWinners = async (req: Request, res: Response) => {
  const activeParentEventId = await redisClient.get("active_parent_event")
  if(activeParentEventId === null)
    return res.status(200).json([])

  const prizesResult = await database.query('SELECT 1 FROM prizes WHERE event_id = $1 LIMIT 1;', [activeParentEventId])
  if(prizesResult.rows.length < 1)
    return res.status(200).json([])

  const result = await database.query(`
      WITH ranked AS (
        SELECT users.username, users.discord_id, leaderboards.points,
               ROW_NUMBER() OVER(ORDER BY points DESC, discord_id DESC, users.id ASC) AS place
        FROM leaderboards
        JOIN users ON users.id = leaderboards.user_id
        WHERE leaderboards.event_id = $1
      )
      SELECT ranked.place::int AS place, ranked.username, ranked.discord_id::text AS discord_id, ranked.points, prizes.skin_name
      FROM ranked
      LEFT JOIN prizes ON prizes.event_id = $1 AND prizes.place = ranked.place
      WHERE ranked.place <= 3
      ORDER BY ranked.place;
  `, [activeParentEventId])

  return res.status(200).json(result.rows.map(row => ({
    place: row.place,
    username: row.username,
    discordId: row.discord_id,
    points: row.points,
    skinName: row.skin_name
  })))
}

export const addMatch = async (req: Request, res: Response) => {
  if(!req.body || !req.body.match)
    throw new AppError("You need to provide match", 400)

  const parsedMatch = newMatch.parse(req.body.match)

  const activeEventId = await redisClient.get("active_event")
  if(activeEventId === null)
    throw new AppError("There is no active event", 400)

  const result = await database.query(`INSERT INTO matches (id, team1, team2, event_id, date, format)
    VALUES ($1, ($2, $3), ($4, $5), $6, $7, $8)
    ON CONFLICT(id)
    DO NOTHING RETURNING id;`,
    [parsedMatch.id, parsedMatch.team1.name, parsedMatch.team1.logo, parsedMatch.team2.name, parsedMatch.team2.logo,
     activeEventId, parsedMatch.date, parsedMatch.format])

  if(result.rows.length === 0)
    throw new AppError("Match with this id already exists", 409)

  await redisClient.del("matches")
  // sent later in one message via sendNotifications
  const notification: TeamNames = { team1Name: parsedMatch.team1.name, team2Name: parsedMatch.team2.name }
  await redisClient.rPush("pending_notifications", JSON.stringify(notification))

  return res.sendStatus(201)
}

export const pendingNotifications = async (req: Request, res: Response) => {
  const pending = await redisClient.lRange("pending_notifications", 0, -1)

  return res.status(200).json(pending.map(p => JSON.parse(p) as TeamNames))
}

export const sendNotifications = async (req: Request, res: Response) => {
  const pending = await redisClient.lRange("pending_notifications", 0, -1)
  if(pending.length === 0)
    throw new AppError("There are no pending notifications", 400)

  await sendMatchesNotification(pending.map(p => JSON.parse(p) as TeamNames))
  await redisClient.lTrim("pending_notifications", pending.length, -1)

  return res.sendStatus(200)
}

export const matchesWithoutResult = async (req: Request, res: Response) => {
  const activeParentEventId = await redisClient.get("active_parent_event")
  if(activeParentEventId === null)
    return res.status(200).json([])

  const result = await database.query(`
    SELECT
      m.id,
      (m.team1).name AS team1_name,
      (m.team1).logo AS team1_logo,
      (m.team2).name AS team2_name,
      (m.team2).logo AS team2_logo,
      m.date,
      m.format
    FROM matches m
    JOIN events e ON e.id = m.event_id
    WHERE (e.id = $1 OR e.parent_event_id = $1)
    AND m.result IS NULL
    AND (m.date IS NULL OR m.date <= $2)
    ORDER BY m.date NULLS FIRST;
  `, [activeParentEventId, Date.now()])

  const matches = result.rows.map((m) => ({
    id: Number(m.id),
    team1: { name: m.team1_name, logo: m.team1_logo },
    team2: { name: m.team2_name, logo: m.team2_logo },
    date: m.date ? Number(m.date) : undefined,
    format: m.format
  }))

  return res.status(200).json(matches)
}

export const setResult = async (req: Request, res: Response) => {
  if(!req.body || !req.body.result)
    throw new AppError("You need to provide result", 400)

  const parsedResult = matchResult.parse(req.body.result)
  const winner = parsedResult.team1Score > parsedResult.team2Score ? 'team1' : 'team2'

  const result = await database.query(`UPDATE matches SET winner_team = $1, result = $2
    WHERE id = $3 AND result IS NULL AND winner_team IS NULL
    RETURNING id;`,
    [winner, `${parsedResult.team1Score}:${parsedResult.team2Score}`, parsedResult.matchId])

  if(result.rows.length === 0)
    throw new AppError("Match doesn't exist or already has result", 409)

  return res.sendStatus(200)
}

export const removeParentEvent = async (req: Request, res: Response) => {
  const activeParentEventId = await redisClient.get("active_parent_event")
  if(activeParentEventId === null)
    return res.status(400).json({ message: "There is no parent event" })

  await redisClient.del("active_parent_event")

  return res.sendStatus(204)
}