package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.PoLineChargeRepository;
import com.poms.repository.PurchaseOrderRepository;
import com.poms.web.dto.InvoiceDtos.InvoiceLineDto;
import com.poms.web.dto.LineChargeDtos.LineChargeDto;
import com.poms.web.dto.LineChargeDtos.LineChargeRequest;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Charges and adjustments on a PO line without a candidate. Each has a reason and is billed like a person on the
 * line: its monthly amount, pro-rated by day for the months of its period (one invoice row per month).
 */
@Service
public class LineChargeService {

    /** A charge's share of one billing month, ready for an invoice. */
    public record Billable(PurchaseOrder po, Project project, InvoiceLineDto line) {}

    static final String KIND = "CHARGE";

    private final PoLineChargeRepository charges;
    private final PurchaseOrderRepository orders;
    private final AuditService audit;

    public LineChargeService(PoLineChargeRepository charges, PurchaseOrderRepository orders, AuditService audit) {
        this.charges = charges; this.orders = orders; this.audit = audit;
    }

    @Transactional(readOnly = true)
    public List<LineChargeDto> forPo(Long poId) {
        PurchaseOrder po = find(poId);
        return charges.findByLineItemPurchaseOrderIdOrderByStartDateDescIdDesc(poId).stream().map(c -> toDto(c, po)).toList();
    }

    @Transactional
    public LineChargeDto add(Long poId, Long lineId, LineChargeRequest req) {
        PurchaseOrder po = find(poId);
        PoLineItem li = po.getLineItems().stream().filter(l -> l.getId().equals(lineId)).findFirst()
                .orElseThrow(() -> ApiException.notFound("Line item " + lineId + " not found on PO " + po.getPoNumber() + "."));
        if (req.to().isBefore(req.from()))
            throw ApiException.rule("The period ends before it starts.", Map.of("to", "Pick an end date on or after " + req.from() + "."));
        if (ChronoUnit.MONTHS.between(YearMonth.from(req.from()), YearMonth.from(req.to())) >= 60)
            throw ApiException.rule("The period is too long.", Map.of("to", "A charge can cover at most 5 years."));
        if (req.monthlyAmount().signum() == 0)
            throw ApiException.rule("Enter an amount.", Map.of("monthlyAmount", "The monthly amount can't be zero."));
        String reason = req.reason().trim();
        if (reason.isEmpty()) throw ApiException.rule("A reason is required.", Map.of("reason", "Say why this charge is billed."));
        PoLineCharge c = charges.save(new PoLineCharge(li, req.from(), req.to(), req.monthlyAmount().setScale(2, java.math.RoundingMode.HALF_UP),
                reason, currentUser()));
        audit.record("PO_LINE_CHARGE_ADDED", "PurchaseOrder", poId, po.getPoNumber() + " / line " + li.getLineNumber(),
                c.getMonthlyAmount() + " " + po.getCurrency() + " per month, " + c.getStartDate() + " to " + c.getEndDate() + ": " + reason);
        return toDto(c, po);
    }

    @Transactional
    public void delete(Long poId, Long chargeId) {
        PurchaseOrder po = find(poId);
        PoLineCharge c = charges.findById(chargeId).filter(x -> x.getLineItem().getPurchaseOrder().getId().equals(poId))
                .orElseThrow(() -> ApiException.notFound("Charge " + chargeId + " not found on PO " + po.getPoNumber() + "."));
        charges.delete(c);
        audit.record("PO_LINE_CHARGE_DELETED", "PurchaseOrder", poId, po.getPoNumber() + " / line " + c.getLineItem().getLineNumber(),
                c.getMonthlyAmount() + " " + po.getCurrency() + " per month, " + c.getStartDate() + " to " + c.getEndDate() + ": " + c.getReason());
    }

    /** Every charge's share of a billing month, as invoice rows (an adjustment: one-off for one month, ongoing for longer). */
    @Transactional(readOnly = true)
    public List<Billable> billable(YearMonth ym) {
        List<Billable> out = new ArrayList<>();
        for (PoLineCharge c : charges.findAllWithDetails()) {
            ProRata.Window w = ProRata.window(ym, c.getStartDate(), c.getEndDate());
            if (w == null) continue;
            PoLineItem li = c.getLineItem();
            PurchaseOrder po = li.getPurchaseOrder();
            String adjustment = YearMonth.from(c.getStartDate()).equals(YearMonth.from(c.getEndDate())) ? InvoiceLineDto.ONE_OFF : InvoiceLineDto.ONGOING;
            String note = "Line charge (no candidate), " + c.getMonthlyAmount().toPlainString() + " " + po.getCurrency() + " per month: " + c.getReason();
            // like a person on the line: "Net Monthly Pay" is the line item's unit price, the amount is the charge for the period
            java.math.BigDecimal unitPrice = li.getMonthlyRate() != null ? li.getMonthlyRate() : c.getMonthlyAmount();
            out.add(new Billable(po, po.getProject(), new InvoiceLineDto(po.getPoNumber(), po.getProject().getName(), li.getLineNumber(),
                    li.getDescription(), "", "Line charge: " + c.getReason(), w.from(), w.to(), w.activeDays(), w.totalDays(),
                    unitPrice, ProRata.amount(c.getMonthlyAmount(), w.activeDays(), w.totalDays()), !w.fullMonth(),
                    note, po.getCurrency(), KIND, null, adjustment)));
        }
        return out;
    }

    /** For consumption: every charge on these lines. */
    @Transactional(readOnly = true)
    public List<PoLineCharge> onPo(Long poId) {
        return charges.findByLineItemPurchaseOrderIdOrderByStartDateDescIdDesc(poId);
    }

    private LineChargeDto toDto(PoLineCharge c, PurchaseOrder po) {
        PoLineItem li = c.getLineItem();
        return new LineChargeDto(c.getId(), li.getId(), li.getLineNumber(), li.getDescription(), c.getStartDate(), c.getEndDate(),
                c.getMonthlyAmount(), ProRata.amountBetween(c.getMonthlyAmount(), c.getStartDate(), c.getEndDate()),
                po.getCurrency(), c.getReason(), c.getCreatedBy(), c.getCreatedAt());
    }

    private PurchaseOrder find(Long id) {
        return orders.findById(id).orElseThrow(() -> ApiException.notFound("Purchase order " + id + " not found."));
    }

    private static String currentUser() {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        return a == null ? null : a.getName();
    }
}
