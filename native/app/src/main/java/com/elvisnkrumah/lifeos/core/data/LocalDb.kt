package com.elvisnkrumah.lifeos.core.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Index
import androidx.room.Insert
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/**
 * The local mirror, the same shape as the web app's IndexedDB (src/lib/data/db.ts):
 * every synced table's rows live in one table keyed "table:id", holding the
 * full server row as JSON. A FIFO queue of mutations waits to be pushed.
 */

@Entity(tableName = "local_rows", indices = [Index(value = ["tbl", "deleted"])])
data class LocalRow(
    @PrimaryKey val key: String,
    val tbl: String,
    val id: String,
    /** The whole server row as a JSON object, `encrypted_data` included. */
    val data: String,
    val updatedAt: String,
    val deleted: Int = 0,
    /** 1 while a local change has not reached the server yet. */
    val dirty: Int = 0,
)

@Entity(tableName = "mutations")
data class Mutation(
    @PrimaryKey(autoGenerate = true) val seq: Long = 0,
    val tbl: String,
    /** insert | update | delete */
    val op: String,
    val rowId: String,
    val payload: String?,
    val createdAt: String,
    val tries: Int = 0,
)

@Entity(tableName = "meta")
data class Meta(@PrimaryKey val key: String, val value: String)

fun rowKey(table: String, id: String) = "$table:$id"

@Dao
interface RowDao {
    @Query("SELECT * FROM local_rows WHERE tbl = :table AND deleted = 0")
    fun observe(table: String): Flow<List<LocalRow>>

    @Query("SELECT * FROM local_rows WHERE tbl = :table AND deleted = 0")
    suspend fun list(table: String): List<LocalRow>

    @Query("SELECT * FROM local_rows WHERE `key` = :key")
    suspend fun get(key: String): LocalRow?

    @Query("SELECT id FROM local_rows WHERE tbl = :table AND dirty = 0")
    suspend fun cleanIds(table: String): List<String>

    @Upsert
    suspend fun put(row: LocalRow)

    @Upsert
    suspend fun putAll(rows: List<LocalRow>)

    @Query("UPDATE local_rows SET dirty = 0 WHERE `key` = :key")
    suspend fun markClean(key: String)

    @Query("DELETE FROM local_rows WHERE tbl = :table AND id IN (:ids) AND dirty = 0")
    suspend fun dropClean(table: String, ids: List<String>)

    @Query("DELETE FROM local_rows")
    suspend fun clear()
}

@Dao
interface MutationDao {
    @Query("SELECT * FROM mutations ORDER BY seq")
    suspend fun all(): List<Mutation>

    @Query("SELECT COUNT(*) FROM mutations")
    fun observeCount(): Flow<Int>

    @Insert
    suspend fun add(m: Mutation)

    @Insert
    suspend fun addAll(m: List<Mutation>)

    @Query("DELETE FROM mutations WHERE seq = :seq")
    suspend fun delete(seq: Long)

    @Query("UPDATE mutations SET tries = :tries WHERE seq = :seq")
    suspend fun setTries(seq: Long, tries: Int)

    @Query("SELECT COUNT(*) FROM mutations WHERE tbl = :table AND rowId = :rowId")
    suspend fun pendingFor(table: String, rowId: String): Int

    @Query("DELETE FROM mutations")
    suspend fun clear()
}

@Dao
interface MetaDao {
    @Query("SELECT value FROM meta WHERE `key` = :key")
    suspend fun get(key: String): String?

    @Query("SELECT value FROM meta WHERE `key` = :key")
    fun observe(key: String): Flow<String?>

    @Upsert
    suspend fun put(meta: Meta)

    @Query("DELETE FROM meta")
    suspend fun clear()
}

@Database(entities = [LocalRow::class, Mutation::class, Meta::class], version = 1, exportSchema = true)
abstract class LocalDb : RoomDatabase() {
    abstract fun rows(): RowDao
    abstract fun mutations(): MutationDao
    abstract fun meta(): MetaDao

    companion object {
        fun create(context: Context): LocalDb =
            Room.databaseBuilder(context, LocalDb::class.java, "lifeos.db").build()
    }
}
