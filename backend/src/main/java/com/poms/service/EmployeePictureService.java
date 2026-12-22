package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.Employee;
import com.poms.domain.EmployeePicture;
import com.poms.domain.ProfileImage;
import com.poms.repository.EmployeeAttachmentRepository;
import com.poms.repository.EmployeePictureRepository;
import com.poms.repository.EmployeeRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Objects;

/** An employee's picture and LinkedIn profile. */
@Service
public class EmployeePictureService {

    private final EmployeeRepository employees;
    private final EmployeePictureRepository pictures;
    private final EmployeeAttachmentRepository attachments;
    private final ResumeParserService resumes;
    private final AuditService audit;

    public EmployeePictureService(EmployeeRepository employees, EmployeePictureRepository pictures, EmployeeAttachmentRepository attachments,
                                  ResumeParserService resumes, AuditService audit) {
        this.employees = employees; this.pictures = pictures; this.attachments = attachments; this.resumes = resumes; this.audit = audit;
    }

    @Transactional(readOnly = true)
    public EmployeePicture picture(Long id) {
        find(id);
        return pictures.findById(id).orElseThrow(() -> ApiException.notFound("No picture."));
    }

    @Transactional
    public void set(Long id, byte[] data) {
        Employee e = find(id);
        ProfileImages.Encoded p = ProfileImages.process(ProfileImage.Kind.AVATAR, data);
        pictures.save(new EmployeePicture(id, p.contentType(), p.bytes()));
        e.setPictureAt(Instant.now());
        audit.record("PICTURE_SET", "Employee", id, e.getEmployeeId(), e.getFullName() + ": picture set");
    }

    @Transactional
    public void remove(Long id) {
        Employee e = find(id);
        if (e.getPictureAt() == null) return;
        pictures.deleteById(id);
        e.setPictureAt(null);
        audit.record("PICTURE_REMOVED", "Employee", id, e.getEmployeeId(), e.getFullName() + ": picture removed");
    }

    @Transactional
    public void setLinkedin(Long id, String value) {
        Employee e = find(id);
        String v = LinkedIn.required(value), before = e.getLinkedin();
        if (Objects.equals(v, before)) return;
        e.setLinkedin(v);
        audit.record("LINKEDIN_SET", "Employee", id, e.getEmployeeId(), e.getFullName() + ": LinkedIn profile "
                + (v == null ? "removed (was " + before + ")" : before == null ? "set to " + v : "changed from " + before + " to " + v));
    }

    /** The LinkedIn profile their caliber CV points to, to confirm before it is saved; null when there is none. */
    @Transactional(readOnly = true)
    public String linkedinInCv(Long id) {
        find(id);
        return attachments.findByEmployeeIdAndPersonalFalseAndCvTrue(id).stream().findFirst().map(a -> resumes.linkedin(a.getFileName(), a.getData())).orElse(null);
    }

    private Employee find(Long id) { return employees.findById(id).orElseThrow(() -> ApiException.notFound("Employee not found.")); }
}
