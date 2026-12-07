'use client'

import BracketMatch from "@/components/predictions-pages/igraj/BracketMatch"
import { useCallback, useEffect, useState } from "react";
import type Prediction from "@/types/Prediction";
import backend from "@/services/api/backend";
import { useQuery } from "@tanstack/react-query";
import Loading from "@/components/shared/Loading";
import dynamic from "next/dynamic";
import Error from "@/components/shared/Error";
import MatchesPoints from "@/types/MatchesPoints";
import UpcomingMatchesApiResponse, { NoMatches, UpcomingMatch } from "@/types/UpcomingMatches";
import NoResult from "@/components/shared/NoResult";
import Submit from "@/components/predictions-pages/igraj/Submit";
import usePredict from "@/utils/mutations/usePredict";
import Footer from "@/components/layout/footer/Footer";

const Event = dynamic(() => import('@/components/shared/Event'),
  {
    ssr: false,
    loading: () => <></>
  }
)

export default function Play() {
  const [userPredictions, setUserPredictions] = useState<Array<Prediction>>([])
  const [showEvent, setShowEvent] = useState(false)

  const matches = useQuery({
    queryKey: ['matches'],
    queryFn: async (): Promise<UpcomingMatch[] | NoMatches> => {
      const { data }: { data: UpcomingMatchesApiResponse } = await backend.get('/matches')
    
      if(!data.matches?.length)
        return { message: data.message, description: data.description }

      return data.matches.map((match: UpcomingMatch) => ({
        ...match,
        id: Number(match.id)
      }))
    },
    staleTime: 1000 * 60 * 5
  })
  const predictions = useQuery({
    queryKey: ['predictions'],
    queryFn: async (): Promise<Prediction[]> => {
      const result = await backend.get('/predictions')
      return result.data.predictions
    }
  })
  const matchesPoints = useQuery({
    queryKey: ['matches-points'],
    queryFn: async (): Promise<MatchesPoints[]> => {
      const result = await backend.get('/matches-points')
      return result.data
    }
  })

  const { mutate, isPending: isMutatePending } = usePredict()

  useEffect(() => {
    setShowEvent(true)
  }, [])

  const handleUserPredictionChange = useCallback(({ matchId, predictedTeam }: Prediction, isSaved: boolean) => {
    setUserPredictions(prev => {
      const arrayWithoutMatchId = prev.filter(p => p.matchId !== matchId)

      return isSaved ? arrayWithoutMatchId : arrayWithoutMatchId.concat([{ matchId, predictedTeam }])
    })
  }, [])

  if(matches.isPending) return <Loading />

  if(matches.error) return <Error err={matches.error} />

  if(predictions.error) return <Error err={predictions.error} />

  if(matches.data && !Array.isArray(matches.data))
    return <NoResult title={ matches.data.message } subtitle={ matches.data.description } />

  if(!predictions.data || !matchesPoints.data)
    return

  const openMatchIds = matches.data.filter(m => !m.live).map(m => m.id)
  const openPredictions = userPredictions.filter(p => openMatchIds.includes(p.matchId))

  const handleSubmit = () => {
    mutate(
      { predictions: openPredictions },
      {
        onSuccess: () => {
          setUserPredictions([])
        }
      }
    );
  }

  return (
    <>
      <div className="w-[calc(100%-2rem)] lg:w-[calc(100%-10rem)] max-w-[1400px] mx-auto mb-4 min-h-[calc(100vh-16rem)] xl:min-h-[calc(100vh-17rem)] flex flex-col items-center relative gap-4 select-none">
        <div className="-mb-1">
          {showEvent && <Event />}
        </div>
        <div className="w-full flex flex-wrap justify-center gap-4 sm:gap-5">
          {
            matches.data.map(match => (
              <BracketMatch
                match={match}
                setPredictions={handleUserPredictionChange}
                backendPrediction={predictions.data.find(el => el.matchId === match.id)}
                matchesPoints={matchesPoints.data.find(el => el.id === match.id)}
                key={match.id}
              />
            ))
          }
        </div>
        <Submit
          handleSubmit={handleSubmit}
          isDisabled={openPredictions.length === 0 || isMutatePending}
        />
      </div>
      <Footer />
    </>
  );
}