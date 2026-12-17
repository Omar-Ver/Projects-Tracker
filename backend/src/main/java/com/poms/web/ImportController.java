package com.poms.web;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.common.ApiException;
import com.poms.service.ExcelImportService;
import com.poms.service.PeopleSheetService;
import com.poms.web.dto.ImportDtos.ImportReport;
import com.poms.web.dto.ImportDtos.PeopleUpdateReport;
import com.poms.web.dto.ImportDtos.SheetColumns;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;

/** Admin only (see SecurityConfig): the HR sheet import (replace all), updating people from a sheet, and blank sheets. */
@RestController
@RequestMapping("/api/import")
public class ImportController {

    private static final MediaType XLSX = MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    private final ExcelImportService service;
    private final PeopleSheetService people;
    private final ObjectMapper json = new ObjectMapper();

    public ImportController(ExcelImportService service, PeopleSheetService people) { this.service = service; this.people = people; }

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
        try (InputStream in = file.getInputStream()) {
            return service.run(in, name(file), poEndDate, clientName, apply);
        }
    }

    /** A blank sheet with the accepted headers: kind=full (the HR tracking sheet) or kind=people (updating people). */
    @GetMapping("/template")
    public ResponseEntity<byte[]> template(@RequestParam(defaultValue = "full") String kind) {
        String file = "people".equalsIgnoreCase(kind) ? "People update - blank.xlsx" : "HR tracking sheet - blank.xlsx";
        return ResponseEntity.ok().contentType(XLSX)
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + file + "\"")
                .body(people.template(kind));
    }

    /** The columns of an uploaded sheet, with sample values and the field each one looks like. */
    @PostMapping(value = "/people/columns", consumes = "multipart/form-data")
    public SheetColumns peopleColumns(@RequestParam("file") MultipartFile file, @RequestParam(required = false) String sheet) throws IOException {
        if (file.isEmpty()) throw ApiException.rule("Choose an Excel file (.xlsx).");
        try (InputStream in = file.getInputStream()) { return people.columns(in, name(file), sheet); }
    }

    /**
     * Updates people from the sheet. mapping = JSON {"columnIndex": "field"}; matchBy = hr | phone | name;
     * onlyEmpty = only fill in empty fields; mode=preview (default) changes nothing, mode=apply saves.
     */
    @PostMapping(value = "/people", consumes = "multipart/form-data")
    public PeopleUpdateReport updatePeople(@RequestParam("file") MultipartFile file, @RequestParam(required = false) String sheet,
                                           @RequestParam String mapping, @RequestParam String matchBy,
                                           @RequestParam(defaultValue = "false") boolean onlyEmpty,
                                           @RequestParam(defaultValue = "preview") String mode) throws IOException {
        if (file.isEmpty()) throw ApiException.rule("Choose an Excel file (.xlsx).");
        Map<Integer, String> map = new HashMap<>();
        try {
            json.readValue(mapping, new TypeReference<Map<String, String>>() {}).forEach((k, v) -> map.put(Integer.valueOf(k), v));
        } catch (Exception ex) {
            throw ApiException.rule("The column choices couldn't be read.");
        }
        try (InputStream in = file.getInputStream()) {
            return people.update(in, name(file), sheet, map, matchBy, onlyEmpty, "apply".equalsIgnoreCase(mode));
        }
    }

    private static String name(MultipartFile file) {
        return file.getOriginalFilename() == null ? "upload.xlsx" : file.getOriginalFilename().replaceAll("[\\r\\n\"]", "");
    }
}
