package com.poms.web;

import com.poms.common.ApiException;
import com.poms.service.ExcelImportService;
import com.poms.web.dto.ImportDtos.ImportReport;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.time.LocalDate;

/** Admin only (see SecurityConfig): preview, then replace all business data from the HR Excel sheet. */
@RestController
@RequestMapping("/api/import")
public class ImportController {

    private final ExcelImportService service;

    public ImportController(ExcelImportService service) { this.service = service; }

    /** mode=preview (default) only reads the file; mode=replace wipes and loads. */
    @PostMapping(value = "/excel", consumes = "multipart/form-data")
    public ImportReport importExcel(@RequestParam("file") MultipartFile file,
                                    @RequestParam(defaultValue = "preview") String mode,
                                    @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate poEndDate,
                                    @RequestParam(required = false) String clientName,
                                    @RequestParam(required = false) String confirm) throws IOException {
        if (file.isEmpty()) throw ApiException.rule("Choose an Excel file (.xlsx).");
        boolean apply = "replace".equalsIgnoreCase(mode);
        if (apply && !"REPLACE".equals(confirm))
            throw ApiException.rule("Type REPLACE to confirm that all current data will be replaced.");
        String name = file.getOriginalFilename() == null ? "upload.xlsx" : file.getOriginalFilename().replaceAll("[\\r\\n]", "");
        try (InputStream in = file.getInputStream()) {
            return service.run(in, name, poEndDate, clientName, apply);
        }
    }
}
