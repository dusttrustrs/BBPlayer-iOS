import { useQuery } from '@tanstack/react-query'

import {
	computeYearInReview,
	getYearListenSummary,
} from '@/lib/yearInReview/stats'

export const yearInReviewKeys = {
	all: ['yearInReview'] as const,
	year: (year: number) => [...yearInReviewKeys.all, year] as const,
	summary: (year: number) =>
		[...yearInReviewKeys.all, 'summary', year] as const,
}

export const useYearInReview = (year: number, enabled = true) => {
	return useQuery({
		queryKey: yearInReviewKeys.year(year),
		queryFn: () => computeYearInReview(year),
		networkMode: 'always',
		staleTime: 0,
		enabled,
	})
}

export const useYearListenSummary = (year: number, enabled: boolean) => {
	return useQuery({
		queryKey: yearInReviewKeys.summary(year),
		queryFn: () => getYearListenSummary(year),
		networkMode: 'always',
		enabled,
	})
}
