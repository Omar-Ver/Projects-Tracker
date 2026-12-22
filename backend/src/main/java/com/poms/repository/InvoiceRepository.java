package com.poms.repository;

import com.poms.domain.Invoice;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface InvoiceRepository extends JpaRepository<Invoice, Long> {
    List<Invoice> findAllByOrderByIssuedAtDesc();

    @EntityGraph(attributePaths = "lines")
    Optional<Invoice> findWithLinesById(Long id);

    /** Issued invoices that bill this employee (blocks deleting the employee). */
    @Query("select distinct i.invoiceNumber from Invoice i join i.lines l where l.employeeCode = :code order by i.invoiceNumber")
    List<String> findNumbersByEmployeeCode(String code);

    /** Issued invoices that bill this employee's time on a PO after a day (its end). */
    @Query("select distinct i.invoiceNumber from Invoice i join i.lines l where l.employeeCode = :code and upper(l.poNumber) = upper(:po) "
            + "and l.lineType = 'SERVICE' and l.periodTo > :after order by i.invoiceNumber")
    List<String> findNumbersBillingAfter(@org.springframework.data.repository.query.Param("code") String code,
            @org.springframework.data.repository.query.Param("po") String po, @org.springframework.data.repository.query.Param("after") java.time.LocalDate after);

    /** Issued invoices that contain this one-time reward (blocks deleting the reward). */
    @Query("select distinct i.invoiceNumber from Invoice i join i.lines l where l.rewardId = :rewardId order by i.invoiceNumber")
    List<String> findNumbersByRewardId(Long rewardId);

    /** Issued invoices that bill this PO (blocks deleting the PO). */
    @Query("select distinct i.invoiceNumber from Invoice i left join i.lines l "
            + "where upper(i.poNumber) = upper(:po) or upper(l.poNumber) = upper(:po) order by i.invoiceNumber")
    List<String> findNumbersByPoNumber(String po);

    /** Invoices with any line on this PO (or issued for it). */
    @Query("select distinct i from Invoice i left join i.lines l where upper(i.poNumber) = upper(:po) or upper(l.poNumber) = upper(:po) order by i.invoiceNumber")
    List<Invoice> findTouchingPo(@org.springframework.data.repository.query.Param("po") String po);

    @Query("select i.invoiceNumber from Invoice i where i.invoiceNumber like concat(:prefix, '%')")
    List<String> findNumbersStartingWith(String prefix);
}
