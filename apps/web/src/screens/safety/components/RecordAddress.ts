'use client';

import type { Route } from 'next';
import { createContext, use } from 'react';
import { serviceRoute } from '@/screens/ui/nav';
import { everyRecord, recordAddress } from '../model/recordFilter';

/** The tab and the year of the page of the member's records, for the addresses in it and in the record it opens. */
export const PickedRecords = createContext(everyRecord);

/** Gives an address of the records with the tab and the year picked, which stay from the list to a record and back. */
export function useRecordAddress(): (path: string) => Route {
  const picked = use(PickedRecords);
  return (path) => serviceRoute(recordAddress(path, picked));
}
