import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import { useAgentRegistry, isAgentsKey } from '../hooks/useAgentRegistry'
import { AgentTable } from '../components/agents/AgentTable'
import SectionErrorBoundary from '../components/common/SectionErrorBoundary'
import { AgentFilterBar } from '../components/agents/AgentFilterBar'
import { AgentFilters } from '../components/agents/AgentFilters'
import { AgentCard } from '../components/agents/AgentCard'
import { AgentDetailModal } from '../components/agents/AgentDetailModal'
import { AgentsPageSkeleton } from '../components/ui/skeleton'
import { EmptyState } from '../components/common/EmptyState'
import type { AgentRecord } from '../types/api'
import {
  allCapabilities,
  filterAndSortAgents,
  filtersFromSearchParams,
  filtersToSearchParams,
  priceDomain,
  type AgentFilters as RegistryFilters,
  type SortKey,
} from '../utils/agentRegistry'
import styles from './AgentsPage.module.css'
import { LastUpdated } from '../components/offline/LastUpdated'

function AgentsPage() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const { agents, loading, error, refetch, fetching, isFirstPage, hasNextPage, nextCursor } = useAgentRegistry({ cursor: searchParams.get('cursor') ?? undefined })
  const [selected, setSelected] = useState<AgentRecord | null>(null)

  const { selectedIds, toggleSelection, selectAll, clearSelection } = useRowSelection(agents, (a) => a.id)

  const filters = useMemo(
    () => filtersFromSearchParams(searchParams),
    [searchParams]
  )

  const updateFilters = useCallback(
    (next: Partial<RegistryFilters>) => {
      const merged = { ...filters, ...next }
      setSearchParams(filtersToSearchParams(merged))
    },
    [filters, setSearchParams]
  )

  const resetFilters = useCallback(() => {
    setSearchParams({})
  }, [setSearchParams])

  const handleSort = useCallback(
    (key: SortKey) => {
      if (filters.sortKey !== key) {
        // Reputation defaults to high-to-low; price to low-to-high.
        updateFilters({ sortKey: key, sortDir: key === 'price' ? 'asc' : 'desc' })
      } else {
        updateFilters({ sortDir: filters.sortDir === 'asc' ? 'desc' : 'asc' })
      }
    },
    [filters, updateFilters]
  )

  const handleToggleCapability = useCallback(
    (cap: string) => {
      const nextCaps = filters.capabilities.includes(cap)
        ? filters.capabilities.filter((c) => c !== cap)
        : [...filters.capabilities, cap]
      updateFilters({ capabilities: nextCaps })
    },
    [filters.capabilities, updateFilters]
  )

  const capabilities = useMemo(() => allCapabilities(agents), [agents])
  const domain = useMemo(() => priceDomain(agents), [agents])
  const visibleAgents = useMemo(
    () => filterAndSortAgents(agents, filters),
    [agents, filters]
  )

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>{t('nav.agentRegistry')}</h1>
          <p className={styles.subtitle}>
            {loading
              ? t('page.agents.loading')
              : `${visibleAgents.length} of ${agents.length} agent${
                  agents.length === 1 ? '' : 's'
                }`}
          </p>
          <LastUpdated match={isAgentsKey} />
        </div>
      </div>

      {error && !loading ? (
        <div className={styles.errorBox} id="registry-error" role="alert">
          <p>{t('page.agents.error', { error })}</p>
          <button type="button" className={styles.retryButton} onClick={refetch}>
            {t('common.retry')}
          </button>
        </div>
      ) : loading && agents.length === 0 ? (
        <AgentsPageSkeleton />
      ) : (
        <div className="fade-in space-y-4">
          <AgentFilters
            searchQuery={filters.query ?? ''}
            onSearchChange={(q) => updateFilters({ query: q })}
            selectedCapabilities={filters.capabilities}
            onToggleCapability={handleToggleCapability}
            availableCapabilities={capabilities}
            sortBy={filters.sortBy ?? 'relevance'}
            onSortChange={(sortBy) => updateFilters({ sortBy })}
            resultCount={visibleAgents.length}
            onReset={resetFilters}
          />

          <AgentFilterBar
            filters={filters}
            availableCapabilities={capabilities}
            priceDomain={domain}
            onChange={updateFilters}
            onReset={resetFilters}
            onRefresh={refetch}
            selectedCount={selectedIds.size}
            onClearSelection={clearSelection}
          />

          {visibleAgents.length === 0 ? (
            <EmptyState
              icon={<Search size={48} />}
              title={filters.query ? `No agents match '${filters.query}'` : t('page.agents.empty', 'No agents match your criteria')}
              description={filters.query ? t('page.agents.emptyDescription', 'Try adjusting your search or filters') : undefined}
              primaryAction={{
                label: t('common.clearFilters', 'Clear filters'),
                onClick: resetFilters,
              }}
              variant="card"
              data-testid="agents-empty"
            />
          ) : (
            <>
              <div data-testid="agents-grid" className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {visibleAgents.map((agent) => (
                  <AgentCard
                    key={agent.id}
                    agent={agent}
                    searchQuery={filters.query}
                    onClick={setSelected}
                  />
                ))}
              </div>

              <SectionErrorBoundary title="Agent table">
                <AgentTable
                  agents={visibleAgents}
                  loading={loading}
                  sortKey={filters.sortKey}
                  sortDir={filters.sortDir}
                  onSort={handleSort}
                  onRowClick={setSelected}
                />
              </SectionErrorBoundary>
            </>
          )}
        </div>
      )}

      {!loading && (
        <nav className={styles.pagination} aria-label={t('page.agents.pagination')} aria-busy={fetching}>
          <span>{t('page.agents.pageFilters')}</span>
          <button type="button" onClick={() => setSearchParams(filtersToSearchParams(filters))} disabled={fetching || isFirstPage}>
            {t('page.agents.firstPage')}
          </button>
          <button type="button" onClick={() => {
            if (nextCursor) setSearchParams({ ...filtersToSearchParams(filters), cursor: nextCursor })
          }} disabled={fetching || !hasNextPage}>
            {t('page.agents.nextPage')}
          </button>
        </nav>
      )}

      <AgentDetailModal agent={selected} onClose={() => setSelected(null)} />
    </div>
  )
}

export default AgentsPage
