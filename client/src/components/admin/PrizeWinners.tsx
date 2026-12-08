"use client"

import { useToast } from "@/context/ToastContext"
import backend from "@/services/api/backend"
import PrizeWinner from "@/types/PrizeWinner"
import { useQuery } from "@tanstack/react-query"

export default function PrizeWinners() {
  const { showToast } = useToast()

  const { data } = useQuery({
    queryKey: ['prize-winners'],
    queryFn: async (): Promise<PrizeWinner[]> => {
      const result = await backend.get('/admin/prize-winners')
      return result.data
    },
    retry: false
  })

  const copyDiscordId = async (discordId: string) => {
    try {
      await navigator.clipboard.writeText(discordId)
      showToast('Discord ID je kopiran!')
    } catch {
      showToast('Nismo uspeli da kopiramo Discord ID.', 'error')
    }
  }

  if(!data || data.length === 0) return null

  return (
    <div className="w-full max-w-[780px] mt-10 bg-secondary rounded-xl border p-6 flex flex-col gap-4">
      <p className="text-sm font-bold tracking-[3px] uppercase text-muted">
        Dobitnici nagrada
      </p>
      <ul className="flex flex-col gap-2">
        {
          data.map(winner => (
            <li key={winner.place} className="px-4 py-3 rounded-lg border bg-white/5 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="font-semibold truncate">
                  { winner.place }. { winner.username } - <span className="font-mono">{ winner.discordId }</span>
                </p>
                <p className="text-sm text-muted truncate">
                  { winner.points } poena · { winner.skinName ?? 'Nema skina za ovo mesto' }
                </p>
              </div>
              <button
                className="h-9 px-4 cursor-pointer rounded-lg border bg-white/5 hover:bg-white/10 active:bg-white/15 duration-300 text-sm"
                onClick={() => copyDiscordId(winner.discordId)}
              >
                Kopiraj ID
              </button>
            </li>
          ))
        }
      </ul>
    </div>
  )
}
