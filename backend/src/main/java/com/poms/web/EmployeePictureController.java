package com.poms.web;

import com.poms.domain.EmployeePicture;
import com.poms.service.EmployeePictureService;
import com.poms.web.dto.TalentDtos.LinkedinRequest;
import jakarta.validation.Valid;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.Collections;
import java.util.Map;

/** An employee's picture and LinkedIn profile. */
@RestController
@RequestMapping("/api/employees/{id}")
public class EmployeePictureController {

    private final EmployeePictureService service;

    public EmployeePictureController(EmployeePictureService service) { this.service = service; }

    @GetMapping("/picture")
    public ResponseEntity<byte[]> picture(@PathVariable Long id) {
        EmployeePicture p = service.picture(id);
        return TalentController.pictureOut(p.getContentType(), p.getData());
    }

    @PostMapping(value = "/picture", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public void set(@PathVariable Long id, @RequestParam("file") MultipartFile file) throws IOException { service.set(id, file.getBytes()); }

    @DeleteMapping("/picture")
    public void remove(@PathVariable Long id) { service.remove(id); }

    @PutMapping("/linkedin")
    public void linkedin(@PathVariable Long id, @Valid @RequestBody LinkedinRequest r) { service.setLinkedin(id, r.linkedin()); }

    @GetMapping("/linkedin-in-cv")
    public Map<String, String> inCv(@PathVariable Long id) { return Collections.singletonMap("linkedin", service.linkedinInCv(id)); }
}
