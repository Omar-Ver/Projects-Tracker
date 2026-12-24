package com.poms.repository;

import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Within one read-only transaction, a whole table (findAll, findAllWithDetails, ...) is read from the database once however many
 * services ask for it: the Dashboard's figures are put together from a dozen parts that each start from the same lists.
 * <ul>
 *   <li>Only in read-only transactions: anything that saves always reads the database as it is now.</li>
 *   <li>It ends with its transaction, so nothing is kept between requests or users and no record outlives its session.</li>
 *   <li>It holds what the database gave, before {@link com.poms.security.ClientVisibility} takes out what the user may not see:
 *       that is applied to every answer, each time.</li>
 * </ul>
 */
public final class ReadOnce {

    @FunctionalInterface
    public interface Read { Object get() throws Throwable; }

    /** Registered with the transaction it belongs to: put aside with it when another one starts inside, gone when it ends. */
    private static final class Lists implements TransactionSynchronization {
        final Map<Object, List<?>> byRead = new HashMap<>();
    }

    private ReadOnce() {}

    /** @param key the repository and its method (one without parameters) */
    public static Object list(Object key, Read read) throws Throwable {
        if (!TransactionSynchronizationManager.isSynchronizationActive() || !TransactionSynchronizationManager.isActualTransactionActive()
                || !TransactionSynchronizationManager.isCurrentTransactionReadOnly()) return read.get();
        Lists lists = null;
        for (TransactionSynchronization s : TransactionSynchronizationManager.getSynchronizations()) if (s instanceof Lists l) lists = l;
        if (lists == null) TransactionSynchronizationManager.registerSynchronization(lists = new Lists());
        List<?> known = lists.byRead.get(key);
        if (known == null) {
            Object result = read.get();
            if (!(result instanceof List<?> l)) return result;
            lists.byRead.put(key, known = List.copyOf(l));
        }
        return new ArrayList<>(known);   // each caller its own list: some sort theirs
    }
}
