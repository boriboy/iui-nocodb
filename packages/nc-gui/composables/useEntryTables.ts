import { UITypes } from 'nocodb-sdk'
import type { TableType } from 'nocodb-sdk'

type Row = Record<string, any>

/** Who may enter data: editors and up, unless the data source that holds the table is set to read-only */
export function useEntryAccess(tableName: string) {
  const { isUIAllowed } = useRoles()
  const { base } = storeToRefs(useBase())
  const { baseTables } = storeToRefs(useTablesStore())

  // no source is injected outside a table view, and without one isUIAllowed always refuses dataEdit
  const canEnter = computed(() => {
    const table = baseTables.value.get(base.value?.id as string)?.find((entry) => entry.table_name === tableName)
    const source = base.value?.sources?.find((entry) => entry.id === table?.source_id)
    // the base knows the role in it; the roles of the user are only loaded with some of the pages
    const role = (base.value as any)?.project_role
    return isUIAllowed('dataEdit', { skipSourceCheck: true, ...(role ? { roles: role } : {}) }) && !source?.is_data_readonly
  })
  return { canEnter }
}

const plain = (value: unknown) => (value == null ? '' : typeof value === 'boolean' ? Number(value) : value)
/** Whether a stored row holds what was sent: numbers come back as numbers or as texts, a tick as 0 or 1 */
const holdsSame = (stored: Row, sent: Row) =>
  Object.entries(sent).every(([column, value]) => {
    const [a, b] = [plain(stored[column]), plain(value)]
    return String(a) === String(b) || (a !== '' && b !== '' && Number(a) === Number(b))
  })

/** A row of an ordered list: what is stored of it, and what was stored last */
export interface StoredItem {
  stored: string | null
  savedSignature: string
}

/**
 * The tables an entry page works on, by their name in the database. `tables` says which columns the page cannot do
 * without: they come with a migration, and NocoDB has to know them before anything is typed.
 */
export function useEntryTables<Name extends string>(
  tables: Record<Name, readonly string[]>,
  page: string,
  mainTable: NoInfer<Name>,
) {
  const { $api } = useNuxtApp()
  const { loadRoles } = useRoles()
  const { canEnter } = useEntryAccess(mainTable)
  const { base } = storeToRefs(useBase())
  const { loadProjectTables } = useTablesStore()
  const { getMeta } = useMetas()

  const tableIds = {} as Record<Name, string>
  const baseId = () => {
    if (!base.value?.id) throw new Error('The current base is not available.')
    return base.value.id
  }

  async function connect() {
    // opened by its address or reloaded, the page is there before the base and the role in it are
    await until(() => base.value?.id).toBeTruthy({ timeout: 20000 })
    const id = baseId()
    await Promise.all([loadProjectTables(id), loadRoles(id)])
    if (!canEnter.value) {
      throw new Error('You can look at the data, but entering it needs the editor role in this base.')
    }
    // the store leaves out link tables, and some of the lists are such tables
    const { list: found = [] } = (await $api.dbTable.list(id, { includeM2M: true })) as { list?: TableType[] }
    await Promise.all(
      (Object.keys(tables) as Name[]).map(async (name) => {
        const table = found.find((entry) => [entry.table_name, entry.title].some((title) => title?.toLowerCase() === name))
        const meta = table?.id ? await getMeta(id, table.id) : null
        const missing = tables[name].filter((column) => !meta?.columns?.some((entry) => entry.title === column))
        if (!meta?.id || missing.length) {
          throw new Error(
            `The ${page} page needs ${name}${missing.length ? ` with ${missing.join(', ')}` : ''}. ` +
              'Apply the database migrations and synchronize this base’s metadata.',
          )
        }
        // an older sync could lose the options of a select column, and NocoDB then takes no value for it
        const empty = meta.columns?.find(
          (column) => column.uidt === UITypes.SingleSelect && !(column.colOptions as any)?.options?.length,
        )
        if (empty) {
          throw new Error(
            `${name}.${empty.title} has lost its options in NocoDB. Synchronize this base’s metadata to bring them back.`,
          )
        }
        tableIds[name] = meta.id
      }),
    )
  }

  async function list(table: Name, query: { where?: string; fields?: string } = {}) {
    const rows: Row[] = []
    while (true) {
      const response = await $api.dbTableRow.list('noco', baseId(), tableIds[table], {
        ...query,
        limit: 1000,
        offset: rows.length,
      } as any)
      const found = response?.list as Row[] | undefined
      if (!Array.isArray(found)) throw new Error(`Could not read ${table}.`)
      rows.push(...found)
      if (!found.length || rows.length >= Number(response.pageInfo?.totalRows ?? 0)) return rows
    }
  }
  const create = (table: Name, values: Row) => $api.dbTableRow.create('noco', baseId(), tableIds[table], values) as Promise<Row>
  const update = (table: Name, id: string | number, values: Row) =>
    $api.dbTableRow.update('noco', baseId(), tableIds[table], encodeURIComponent(String(id)), values)
  const remove = async (table: Name, id: string | number) => {
    try {
      await $api.dbTableRow.delete('noco', baseId(), tableIds[table], encodeURIComponent(String(id)))
    } catch (error: any) {
      // gone already: an earlier try reached the database and only its answer was lost
      if (error?.response?.status !== 404) throw error
    }
  }
  /** For a table whose key is more than one column: a row is named by all of them */
  const removeByKeys = (table: Name, keys: Row[]) => $api.dbTableRow.bulkDelete('noco', baseId(), tableIds[table], keys)

  /**
   * Saves the rows of a list that keeps its order in a numbered column, with the number unique in the list. Deleted rows
   * have to be gone already: from the first row on, every number then moves to one that is free.
   */
  async function saveOrdered(
    table: Name,
    key: string,
    order: string,
    parent: { column: string; id: number },
    changes: { item: StoredItem; number: number; signature: string; values: Row }[],
  ) {
    for (const { item, number, signature, values } of changes) {
      const row = { ...values, [order]: number }
      if (item.stored) {
        await update(table, item.stored, row)
      } else {
        try {
          item.stored = String((await create(table, { ...row, [parent.column]: parent.id, data_source: 'ui_entry' }))[key])
        } catch (error) {
          // an earlier try may have reached the database although its answer was lost: go on with that row
          const [existing] = await list(table, { where: `(${parent.column},eq,${parent.id})~and(${order},eq,${number})` })
          if (!existing) throw error
          if (!holdsSame(existing, row)) {
            throw new Error('Somebody else has added a row here meanwhile. Go back to the list and open this again.')
          }
          item.stored = String(existing[key])
          await update(table, item.stored, row)
        }
      }
      item.savedSignature = signature
    }
  }

  return { tableIds, canEnter, connect, list, create, update, remove, removeByKeys, saveOrdered }
}
